import { Response } from 'express';
import asyncHandler from 'express-async-handler';
import { workflowService } from './workflow.service';
import { createWorkflowSchema, updateWorkflowSchema, executeWorkflowSchema, testNodeSchema, createCustomPluginSchema } from './workflow.schema';
import { AuthRequest } from '../../middleware/auth.middleware';
import { NotFoundError, UnauthorizedError, ValidationError } from '../../middleware/error.middleware';
import { executionQueue } from '../../workers/queue';
import { isRedisConnected } from '../../lib/redis';
import { workflowExecutor } from '../../engine/executor';
import { resolveNodeParameters } from '../../engine/template';
import { nodeRegistry } from '../../nodes/registry';
import { credentialService } from '../credentials/credential.service';
import { workspaceService } from '../workspaces/workspace.service';
import { memoryStore } from '../../db/memoryStore';

function getWorkspaceId(req: AuthRequest): string {
  const id = req.headers['x-workspace-id'] as string || req.query.workspaceId as string;
  if (!id) throw new UnauthorizedError('X-Workspace-Id header required');
  return id;
}

export const createWorkflow = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  const { body } = createWorkflowSchema.parse({ body: req.body });
  const workflow = await workflowService.create(req.user.sub, workspaceId, body);
  res.status(201).json(workflow);
});

export const getWorkflows = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  const page = Number(req.query.page) || 1;
  const pageSize = Math.min(Number(req.query.pageSize) || 20, 100);
  const workflows = await workflowService.getAll(req.user.sub, workspaceId, page, pageSize);
  res.json(workflows);
});

export const getWorkflow = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  const workflow = await workflowService.getById(req.params.id, req.user.sub, workspaceId);
  res.json(workflow);
});

export const updateWorkflow = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  const { body } = updateWorkflowSchema.parse({ body: req.body });
  const workflow = await workflowService.update(req.params.id, req.user.sub, workspaceId, body);
  res.json(workflow);
});

export const deleteWorkflow = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  await workflowService.delete(req.params.id, req.user.sub, workspaceId);
  res.status(204).send();
});

export const executeWorkflow = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  const { body } = executeWorkflowSchema.parse({ body: req.body });
  
  const { execution, graph } = await workflowService.createExecution(
    req.params.id, req.user.sub, workspaceId, body.data
  );

  if (isRedisConnected) {
    // Queue the execution via BullMQ
    const job = await executionQueue.add('execute-workflow', {
      executionId: execution.id,
      graph,
      triggerData: body.data,
    });

    res.status(202).json({
      executionId: execution.id,
      jobId: job.id,
      status: 'pending',
      message: 'Workflow execution queued in BullMQ',
    });
  } else {
    // Execute directly in-process for local development
    workflowExecutor.execute(execution.id, graph, body.data).catch((err) => {
      console.error('In-process execution error:', err);
    });

    res.status(202).json({
      executionId: execution.id,
      jobId: 'local-process',
      status: 'running',
      message: 'Workflow execution running in local process',
    });
  }
});

export const getWorkflowVersions = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  const versions = await workflowService.getVersions(req.params.id, req.user.sub, workspaceId);
  res.json(versions);
});

export const getNodeDefinitions = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const nodes = workflowService.getNodeDefinitions();
  res.json(nodes);
});

export const registerCustomPlugin = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  await workspaceService.assertRole(workspaceId, req.user.sub, ['owner', 'admin', 'editor']);

  const { body } = createCustomPluginSchema.parse({ body: req.body });
  if (body.mode === 'http' && !body.endpointUrl?.trim()) {
    throw new ValidationError('Endpoint URL is required for HTTP custom connectors');
  }

  const slug = body.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plugin';
  const type = `custom.${slug}-${Date.now().toString(36).slice(-4)}`;

  const plugin = {
    type,
    label: body.label.trim(),
    category: body.category,
    description: body.description.trim(),
    mode: body.mode,
    method: body.method,
    endpointUrl: body.endpointUrl?.trim(),
    headersJson: body.headersJson,
    code: body.code,
    createdAt: new Date(),
  };

  memoryStore.customPlugins.set(type, plugin);
  memoryStore.schedulePersist();
  const registered = nodeRegistry.registerCustomPlugin(plugin);

  res.status(201).json({
    type: registered.type,
    category: registered.category,
    label: registered.label,
    description: registered.description,
    icon: registered.icon,
    color: registered.color,
    inputs: registered.inputs,
    outputs: registered.outputs,
    credentials: registered.credentials || [],
    parameters: registered.parameters,
  });
});

export const deleteCustomPlugin = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  await workspaceService.assertRole(workspaceId, req.user.sub, ['owner', 'admin']);

  const type = req.params.type;
  if (!type.startsWith('custom.')) {
    throw new ValidationError('Only custom connectors can be uninstalled');
  }

  memoryStore.customPlugins.delete(type);
  memoryStore.schedulePersist();
  nodeRegistry.unregister(type);
  res.status(204).send();
});

export const testNodeStep = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (!req.user) throw new UnauthorizedError();
  const workspaceId = getWorkspaceId(req);
  await workspaceService.assertRole(workspaceId, req.user.sub, ['owner', 'admin', 'editor']);

  const nodeType = req.params.type;
  const handler = nodeRegistry.get(nodeType);
  if (!handler) throw new NotFoundError(`Node type ${nodeType}`);

  const { body } = testNodeSchema.parse({ body: req.body });
  const credId = body.credentialId || (body.parameters._credentialId as string | undefined);
  const credentials = await credentialService.getWorkspaceCredentialsMap(workspaceId, credId).catch(() => ({}));

  const logs: Array<{ level: string; message: string; timestamp: string }> = [];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort('Step test timeout (30s)'), 30_000);
  const startedAt = Date.now();

  try {
    const inputs: Record<string, unknown[]> = {
      input: [body.inputData ?? {}],
      __trigger__: [body.inputData ?? {}],
    };

    const resolvedParams = resolveNodeParameters(body.parameters, inputs);

    const result = await handler.execute({
      nodeId: `test-${Date.now()}`,
      parameters: resolvedParams,
      inputs,
      credentials,
      executionId: `step-test-${Date.now()}`,
      workspaceId,
      logger: {
        info: async (message) => { logs.push({ level: 'info', message, timestamp: new Date().toISOString() }); },
        warn: async (message) => { logs.push({ level: 'warn', message, timestamp: new Date().toISOString() }); },
        error: async (message) => { logs.push({ level: 'error', message, timestamp: new Date().toISOString() }); },
        debug: async (message) => { logs.push({ level: 'debug', message, timestamp: new Date().toISOString() }); },
      },
      signal: controller.signal,
    });

    res.json({
      success: result.success,
      nodeType,
      data: result.data ?? null,
      error: result.error,
      durationMs: Math.max(1, Date.now() - startedAt),
      logs,
    });
  } catch (err: any) {
    res.json({
      success: false,
      nodeType,
      data: null,
      error: err?.message || String(err),
      durationMs: Math.max(1, Date.now() - startedAt),
      logs,
    });
  } finally {
    clearTimeout(timeout);
  }
});
