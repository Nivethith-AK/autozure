import { describe, it, expect, beforeEach } from 'vitest';
import { WorkflowExecutor } from './executor';
import { memoryStore } from '../db/memoryStore';
import { credentialService } from '../modules/credentials/credential.service';
import { generateEncryptionKey } from '../lib/crypto';
import { WorkflowGraph } from '@autozure/types';

describe('WorkflowExecutor Engine', () => {
  const executor = new WorkflowExecutor();
  const userId = 'user-admin-default';
  const workspaceId = 'ws-default-001';

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || generateEncryptionKey();
    memoryStore.executions.clear();
    memoryStore.nodeResults.clear();
    memoryStore.logs.clear();
  });

  it('routes conditional branches strictly down the matching true/false port and skips untaken branches', async () => {
    const executionId = 'exec-branch-test-1';
    memoryStore.executions.set(executionId, {
      id: executionId,
      workflowId: 'wf-sample-welcome',
      workspaceId,
      status: 'pending',
      triggerType: 'manual',
      startedAt: new Date(),
    } as any);

    const graph: WorkflowGraph = {
      nodes: [
        {
          id: 'n-trigger',
          type: 'trigger.manual',
          position: { x: 0, y: 0 },
          data: {
            type: 'trigger.manual',
            label: 'Manual Trigger',
            parameters: { data: JSON.stringify({ tier: 'enterprise' }) },
          },
        },
        {
          id: 'n-cond',
          type: 'logic.condition',
          position: { x: 200, y: 0 },
          data: {
            type: 'logic.condition',
            label: 'Check Tier',
            parameters: { field: 'tier', operator: 'equals', value: 'enterprise' },
          },
        },
        {
          id: 'n-true-branch',
          type: 'data.setVariable',
          position: { x: 400, y: -60 },
          data: {
            type: 'data.setVariable',
            label: 'Enterprise Handler',
            parameters: { assignments: JSON.stringify({ routed: 'true-path' }), keepOriginal: false },
          },
        },
        {
          id: 'n-false-branch',
          type: 'data.setVariable',
          position: { x: 400, y: 60 },
          data: {
            type: 'data.setVariable',
            label: 'Standard Handler',
            parameters: { assignments: JSON.stringify({ routed: 'false-path' }), keepOriginal: false },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'n-trigger', target: 'n-cond', sourceHandle: 'output', targetHandle: 'input' },
        { id: 'e2', source: 'n-cond', target: 'n-true-branch', sourceHandle: 'true', targetHandle: 'input' },
        { id: 'e3', source: 'n-cond', target: 'n-false-branch', sourceHandle: 'false', targetHandle: 'input' },
      ],
    };

    await executor.execute(executionId, graph, {});

    const exec = memoryStore.executions.get(executionId);
    expect(exec?.status).toBe('success');

    const results = memoryStore.nodeResults.get(executionId) || [];
    const trueRes = results.find((r) => r.nodeId === 'n-true-branch');
    const falseRes = results.find((r) => r.nodeId === 'n-false-branch');

    expect(trueRes?.status).toBe('success');
    expect((trueRes?.outputData as any)?.routed).toBe('true-path');
    expect(falseRes?.status).toBe('skipped');
  });

  it('hydrates decrypted workspace credentials cleanly for nodes', async () => {
    const created = await credentialService.create(userId, workspaceId, {
      name: 'Test OpenAI Vault Key',
      type: 'openai',
      data: { apiKey: 'sk-test-hydrated-secret-123' },
    });

    const credsMap = await credentialService.getWorkspaceCredentialsMap(workspaceId, created.id);
    expect(credsMap.apiKey).toBe('sk-test-hydrated-secret-123');
    expect(credsMap.openai).toBe('sk-test-hydrated-secret-123');

    await credentialService.delete(created.id, userId, workspaceId);
  });

  it('interpolates {{input.*}} and {{$node[...]}} templates across multi-node execution', async () => {
    const executionId = 'exec-template-test-1';
    memoryStore.executions.set(executionId, {
      id: executionId,
      workflowId: 'wf-sample-welcome',
      workspaceId,
      status: 'pending',
      triggerType: 'manual',
      startedAt: new Date(),
    } as any);

    const graph: WorkflowGraph = {
      nodes: [
        {
          id: 'n-trig',
          type: 'trigger.manual',
          position: { x: 0, y: 0 },
          data: {
            type: 'trigger.manual',
            label: 'Trigger',
            parameters: { data: JSON.stringify({ account: 'autozure-pro', count: 7 }) },
          },
        },
        {
          id: 'n-var',
          type: 'data.setVariable',
          position: { x: 200, y: 0 },
          data: {
            type: 'data.setVariable',
            label: 'Render Banner',
            parameters: {
              assignments: JSON.stringify({
                banner: 'Account={{input.account}} Count={{$trigger.initialCount}}',
                fromNode: '{{$node["n-trig"].account}}',
              }),
              keepOriginal: true,
            },
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'n-trig', target: 'n-var', sourceHandle: 'output', targetHandle: 'input' },
      ],
    };

    await executor.execute(executionId, graph, { initialCount: 99 });

    const results = memoryStore.nodeResults.get(executionId) || [];
    const varRes = results.find((r) => r.nodeId === 'n-var');
    expect(varRes?.status).toBe('success');
    expect((varRes?.outputData as any)?.banner).toBe('Account=autozure-pro Count=99');
    expect((varRes?.outputData as any)?.fromNode).toBe('autozure-pro');
  });
});
