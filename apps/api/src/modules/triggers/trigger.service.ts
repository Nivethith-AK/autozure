import { eq, and } from 'drizzle-orm';
import cron from 'node-cron';
import crypto from 'crypto';
import { db, isDbConnected } from '../../db';
import { memoryStore, StoredTrigger } from '../../db/memoryStore';
import { workflowTriggers, workflows, executions } from '../../db/schema';
import { workspaceService } from '../workspaces/workspace.service';
import { NotFoundError, UnauthorizedError, ValidationError } from '../../middleware/error.middleware';
import { schedulerQueue, executionQueue } from '../../workers/queue';
import { isRedisConnected } from '../../lib/redis';
import { workflowExecutor } from '../../engine/executor';
import { logger } from '../../lib/logger';
import { WorkflowGraph } from '@autozure/types';

export class TriggerService {
  private localCronTasks: Map<string, cron.ScheduledTask> = new Map();

  private registerLocalCron(trigger: { id: string; workflowId: string; workspaceId?: string; config: any }) {
    const existing = this.localCronTasks.get(trigger.id);
    if (existing) {
      existing.stop();
      this.localCronTasks.delete(trigger.id);
    }

    const pattern = String(trigger.config?.cron || '').trim();
    if (!pattern || !cron.validate(pattern)) return;

    const timezone = String(trigger.config?.timezone || 'UTC');
    const task = cron.schedule(
      pattern,
      () => {
        this.fireScheduledTrigger(trigger.id, trigger.workflowId).catch((err) => {
          logger.error(`Local scheduler error for trigger ${trigger.id}:`, err);
        });
      },
      { timezone }
    );
    this.localCronTasks.set(trigger.id, task);
    logger.info(`Local cron registered [${trigger.id}] pattern="${pattern}" tz="${timezone}"`);
  }

  private unregisterLocalCron(triggerId: string) {
    const existing = this.localCronTasks.get(triggerId);
    if (existing) {
      existing.stop();
      this.localCronTasks.delete(triggerId);
    }
  }

  async initializeLocalSchedules() {
    if (isRedisConnected) return;
    const triggers: StoredTrigger[] = !isDbConnected
      ? Array.from(memoryStore.triggers.values()).filter((t) => t.type === 'schedule' && t.active)
      : (await db.query.workflowTriggers.findMany({
          where: and(eq(workflowTriggers.type, 'schedule'), eq(workflowTriggers.active, true)),
        }) as unknown as StoredTrigger[]);

    for (const trig of triggers) {
      this.registerLocalCron(trig);
    }
  }

  stopAllLocalSchedules() {
    for (const task of this.localCronTasks.values()) {
      task.stop();
    }
    this.localCronTasks.clear();
  }

  private async fireScheduledTrigger(triggerId: string, workflowId: string) {
    const workflow = !isDbConnected
      ? memoryStore.workflows.get(workflowId)
      : await db.query.workflows.findFirst({ where: eq(workflows.id, workflowId) });

    if (!workflow || (!workflow.active && workflow.status !== 'active')) return;

    const triggerData = { _scheduledAt: new Date().toISOString(), triggerId };

    if (!isDbConnected) {
      const executionId = `exec-${Date.now()}`;
      memoryStore.executions.set(executionId, {
        id: executionId,
        workflowId,
        workspaceId: workflow.workspaceId,
        status: 'pending',
        triggerType: 'schedule',
        triggerData,
        startedAt: new Date(),
      } as any);
      memoryStore.schedulePersist();
      await workflowExecutor.execute(executionId, workflow.graph as WorkflowGraph, triggerData);
      return;
    }

    const [execution] = await db.insert(executions).values({
      workflowId,
      workspaceId: workflow.workspaceId,
      status: 'pending',
      triggerType: 'schedule',
      triggerData,
      startedAt: new Date(),
    }).returning();

    await workflowExecutor.execute(execution.id, workflow.graph as WorkflowGraph, triggerData);
  }

  async createWebhookTrigger(userId: string, workflowId: string, workspaceId: string, config: Record<string, unknown> = {}) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor']);

    const workflow = !isDbConnected
      ? memoryStore.workflows.get(workflowId)
      : await db.query.workflows.findFirst({ where: eq(workflows.id, workflowId) });
    if (!workflow || workflow.workspaceId !== workspaceId) throw new NotFoundError('Workflow');

    const webhookPath = `${workflowId}-${crypto.randomBytes(6).toString('hex')}`;
    const webhookSecret = crypto.randomBytes(24).toString('hex');

    if (!isDbConnected) {
      const trigger: StoredTrigger = {
        id: `trig-${Date.now()}`,
        workflowId,
        type: 'webhook',
        config,
        active: true,
        webhookPath,
        webhookSecret,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.triggers.set(trigger.id, trigger);
      memoryStore.schedulePersist();
      return { ...trigger, webhookUrl: `/webhooks/${webhookPath}` };
    }

    const [trigger] = await db.insert(workflowTriggers).values({
      workflowId,
      type: 'webhook',
      config,
      active: true,
      webhookPath,
      webhookSecret,
    }).returning();

    return { ...trigger, webhookUrl: `/webhooks/${webhookPath}` };
  }

  async createScheduleTrigger(userId: string, workflowId: string, workspaceId: string, config: { cron: string; timezone?: string }) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor']);

    if (!config.cron || !cron.validate(config.cron.trim())) {
      throw new ValidationError('Invalid cron expression', { cron: ['Provide a valid 5-field or 6-field cron expression'] });
    }

    const workflow = !isDbConnected
      ? memoryStore.workflows.get(workflowId)
      : await db.query.workflows.findFirst({ where: eq(workflows.id, workflowId) });
    if (!workflow || workflow.workspaceId !== workspaceId) throw new NotFoundError('Workflow');

    if (!isDbConnected) {
      const trigger: StoredTrigger = {
        id: `trig-${Date.now()}`,
        workflowId,
        type: 'schedule',
        config,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.triggers.set(trigger.id, trigger);
      memoryStore.schedulePersist();
      if (!isRedisConnected) {
        this.registerLocalCron(trigger);
      }
      return trigger;
    }

    const [trigger] = await db.insert(workflowTriggers).values({
      workflowId,
      type: 'schedule',
      config,
      active: true,
    }).returning();

    if (isRedisConnected) {
      await schedulerQueue.add(
        `schedule-${trigger.id}`,
        { workflowId, triggerId: trigger.id, workspaceId },
        { repeat: { pattern: config.cron, tz: config.timezone || 'UTC' } }
      );
    } else {
      this.registerLocalCron(trigger);
    }

    return trigger;
  }

  async getTriggers(workflowId: string, userId: string, workspaceId: string) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor', 'viewer']);
    if (!isDbConnected) {
      return Array.from(memoryStore.triggers.values()).filter((t) => t.workflowId === workflowId);
    }
    return db.query.workflowTriggers.findMany({
      where: eq(workflowTriggers.workflowId, workflowId),
    });
  }

  async toggleTrigger(triggerId: string, userId: string, workspaceId: string, active: boolean) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor']);
    if (!isDbConnected) {
      const trigger = memoryStore.triggers.get(triggerId);
      if (!trigger) throw new NotFoundError('Trigger');
      trigger.active = active;
      trigger.updatedAt = new Date();
      if (trigger.type === 'schedule' && !isRedisConnected) {
        if (active) this.registerLocalCron(trigger);
        else this.unregisterLocalCron(triggerId);
      }
      memoryStore.schedulePersist();
      return trigger;
    }

    const [updated] = await db.update(workflowTriggers)
      .set({ active, updatedAt: new Date() })
      .where(eq(workflowTriggers.id, triggerId))
      .returning();
    if (!updated) throw new NotFoundError('Trigger');

    if (updated.type === 'schedule' && !isRedisConnected) {
      if (active) this.registerLocalCron(updated);
      else this.unregisterLocalCron(triggerId);
    }
    return updated;
  }

  async deleteTrigger(triggerId: string, userId: string, workspaceId: string) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor']);

    if (!isDbConnected) {
      const trigger = memoryStore.triggers.get(triggerId);
      if (!trigger) throw new NotFoundError('Trigger');
      this.unregisterLocalCron(triggerId);
      memoryStore.triggers.delete(triggerId);
      memoryStore.schedulePersist();
      return;
    }

    const trigger = await db.query.workflowTriggers.findFirst({ where: eq(workflowTriggers.id, triggerId) });
    if (!trigger) throw new NotFoundError('Trigger');

    if (trigger.type === 'schedule') {
      this.unregisterLocalCron(triggerId);
      if (isRedisConnected) {
        const jobs = await schedulerQueue.getRepeatableJobs();
        const job = jobs.find(j => j.name === `schedule-${triggerId}`);
        if (job) await schedulerQueue.removeRepeatableByKey(job.key);
      }
    }

    await db.delete(workflowTriggers).where(eq(workflowTriggers.id, triggerId));
  }

  async handleWebhook(
    webhookPath: string,
    method: string,
    headers: Record<string, string>,
    body: unknown,
    query: Record<string, unknown> = {}
  ) {
    let trigger: StoredTrigger | any = !isDbConnected
      ? Array.from(memoryStore.triggers.values()).find((t) => t.webhookPath === webhookPath && t.active)
      : await db.query.workflowTriggers.findFirst({
          where: and(
            eq(workflowTriggers.webhookPath, webhookPath),
            eq(workflowTriggers.active, true)
          ),
        });

    let workflow: any = null;

    if (trigger) {
      workflow = !isDbConnected
        ? memoryStore.workflows.get(trigger.workflowId)
        : await db.query.workflows.findFirst({
            where: eq(workflows.id, trigger.workflowId),
          });
    } else {
      // Fallback: allow calling /webhooks/:workflowId directly if workflow is active
      workflow = !isDbConnected
        ? memoryStore.workflows.get(webhookPath)
        : await db.query.workflows.findFirst({ where: eq(workflows.id, webhookPath) });
      if (!workflow) throw new NotFoundError('Webhook');
    }

    if (!workflow || (!workflow.active && workflow.status !== 'active')) {
      throw new ValidationError('Workflow is not active — activate the workflow before invoking its webhook');
    }

    // Optional secret enforcement
    if (trigger?.config?.requireSecret && trigger.webhookSecret) {
      const incomingSecret = headers['x-autozure-secret'] || headers['x-webhook-secret'];
      if (incomingSecret !== trigger.webhookSecret) {
        throw new UnauthorizedError('Invalid webhook secret');
      }
    }

    // Optional HTTP method check
    const expectedMethod = trigger?.config?.method as string | undefined;
    if (expectedMethod && expectedMethod !== 'ANY' && expectedMethod.toUpperCase() !== method.toUpperCase()) {
      throw new ValidationError(`Expected HTTP ${expectedMethod}, received ${method}`);
    }

    const triggerData = { method, headers, query, body, _webhookPath: webhookPath };
    const responseMode = trigger?.config?.response || 'immediate';

    let executionId: string;
    if (!isDbConnected) {
      executionId = `exec-${Date.now()}`;
      memoryStore.executions.set(executionId, {
        id: executionId,
        workflowId: workflow.id,
        workspaceId: workflow.workspaceId,
        status: 'pending',
        triggerType: 'webhook',
        triggerData,
        startedAt: new Date(),
      } as any);
      memoryStore.schedulePersist();
    } else {
      const [execution] = await db.insert(executions).values({
        workflowId: workflow.id,
        workspaceId: workflow.workspaceId,
        status: 'pending',
        triggerType: 'webhook',
        triggerData,
        startedAt: new Date(),
      }).returning();
      executionId = execution.id;
    }

    if (responseMode === 'sync') {
      await workflowExecutor.execute(executionId, workflow.graph as WorkflowGraph, triggerData);
      const exec = !isDbConnected
        ? memoryStore.executions.get(executionId)
        : await db.query.executions.findFirst({ where: eq(executions.id, executionId) });
      const nodeResults = !isDbConnected ? (memoryStore.nodeResults.get(executionId) || []) : [];
      return { executionId, accepted: true, status: exec?.status || 'success', nodeResults };
    }

    if (isRedisConnected) {
      await executionQueue.add('execute-workflow', {
        executionId,
        graph: workflow.graph as WorkflowGraph,
        triggerData,
      });
    } else {
      workflowExecutor.execute(executionId, workflow.graph as WorkflowGraph, triggerData).catch((err) => {
        logger.error('Async webhook execution error:', err);
      });
    }

    return { executionId, accepted: true, status: 'pending' };
  }
}

export const triggerService = new TriggerService();
