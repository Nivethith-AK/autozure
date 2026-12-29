import {
  User,
  Workspace,
  Workflow,
  Execution,
  NodeExecutionResult,
  ExecutionLog,
  Credential,
} from '@autozure/types';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

export interface StoredUser extends User {
  passwordHash: string;
}

export interface StoredCredential extends Credential {
  encryptedData: string;
  iv: string;
}

export interface StoredTrigger {
  id: string;
  workflowId: string;
  type: 'manual' | 'webhook' | 'schedule';
  config: Record<string, unknown>;
  active: boolean;
  webhookPath?: string;
  webhookSecret?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredCustomPlugin {
  type: string;
  label: string;
  category: string;
  description: string;
  mode: 'http' | 'script';
  method?: string;
  endpointUrl?: string;
  headersJson?: string;
  code?: string;
  createdAt: Date;
}

const STORE_FILE = path.resolve(process.cwd(), 'data', 'autozure-store.json');

class MemoryStore {
  users: Map<string, StoredUser> = new Map();
  refreshTokens: Map<string, { userId: string; token: string; expiresAt: Date }> = new Map();
  workspaces: Map<string, Workspace> = new Map();
  workspaceMembers: Map<string, { workspaceId: string; userId: string; role: string }> = new Map();
  workflows: Map<string, Workflow & { active: boolean }> = new Map();
  workflowVersions: Map<string, any[]> = new Map(); // workflowId -> versions
  triggers: Map<string, StoredTrigger> = new Map(); // triggerId -> trigger
  customPlugins: Map<string, StoredCustomPlugin> = new Map(); // pluginType -> custom plugin
  executions: Map<string, Execution> = new Map();
  nodeResults: Map<string, NodeExecutionResult[]> = new Map(); // executionId -> results
  logs: Map<string, ExecutionLog[]> = new Map(); // executionId -> logs
  credentials: Map<string, StoredCredential> = new Map();

  private persistTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.seedDefaults();
    this.loadFromDisk();
  }

  /** Persist in-memory state cleanly when running in standalone zero-DB mode */
  schedulePersist() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_FILE_PERSISTENCE === '1') return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      try {
        const dir = path.dirname(STORE_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const payload = {
          users: Array.from(this.users.entries()),
          workspaces: Array.from(this.workspaces.entries()),
          workspaceMembers: Array.from(this.workspaceMembers.entries()),
          workflows: Array.from(this.workflows.entries()),
          workflowVersions: Array.from(this.workflowVersions.entries()),
          triggers: Array.from(this.triggers.entries()),
          customPlugins: Array.from(this.customPlugins.entries()),
          credentials: Array.from(this.credentials.entries()),
          executions: Array.from(this.executions.entries()).slice(-100),
          nodeResults: Array.from(this.nodeResults.entries()).slice(-100),
          logs: Array.from(this.logs.entries()).slice(-100),
        };
        fs.writeFileSync(STORE_FILE, JSON.stringify(payload), 'utf8');
      } catch {
        // Non-fatal in read-only environments
      }
    }, 300);
    if (this.persistTimer.unref) this.persistTimer.unref();
  }

  private loadFromDisk() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_FILE_PERSISTENCE === '1') return;
    try {
      if (!fs.existsSync(STORE_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      const reviveDates = (obj: any) => {
        if (!obj || typeof obj !== 'object') return obj;
        for (const k of ['createdAt', 'updatedAt', 'startedAt', 'finishedAt', 'lastRunAt', 'timestamp', 'expiresAt']) {
          if (typeof obj[k] === 'string') obj[k] = new Date(obj[k]);
        }
        return obj;
      };
      if (Array.isArray(raw.users)) raw.users.forEach(([k, v]: [string, any]) => this.users.set(k, reviveDates(v)));
      if (Array.isArray(raw.workspaces)) raw.workspaces.forEach(([k, v]: [string, any]) => this.workspaces.set(k, reviveDates(v)));
      if (Array.isArray(raw.workspaceMembers)) raw.workspaceMembers.forEach(([k, v]: [string, any]) => this.workspaceMembers.set(k, v));
      if (Array.isArray(raw.workflows)) raw.workflows.forEach(([k, v]: [string, any]) => this.workflows.set(k, reviveDates(v)));
      if (Array.isArray(raw.workflowVersions)) raw.workflowVersions.forEach(([k, v]: [string, any]) => this.workflowVersions.set(k, v));
      if (Array.isArray(raw.triggers)) raw.triggers.forEach(([k, v]: [string, any]) => this.triggers.set(k, reviveDates(v)));
      if (Array.isArray(raw.customPlugins)) raw.customPlugins.forEach(([k, v]: [string, any]) => this.customPlugins.set(k, reviveDates(v)));
      if (Array.isArray(raw.credentials)) raw.credentials.forEach(([k, v]: [string, any]) => this.credentials.set(k, reviveDates(v)));
      if (Array.isArray(raw.executions)) raw.executions.forEach(([k, v]: [string, any]) => this.executions.set(k, reviveDates(v)));
      if (Array.isArray(raw.nodeResults)) raw.nodeResults.forEach(([k, v]: [string, any]) => this.nodeResults.set(k, v));
      if (Array.isArray(raw.logs)) raw.logs.forEach(([k, v]: [string, any]) => this.logs.set(k, Array.isArray(v) ? v.map(reviveDates) : v));
    } catch {
      // Ignore corrupt local snapshot and continue with defaults
    }
  }

  private seedDefaults() {
    const defaultUserId = 'user-admin-default';
    const defaultWorkspaceId = 'ws-default-001';

    // Seed default admin user
    const passwordHash = bcrypt.hashSync('password123', 8);
    this.users.set(defaultUserId, {
      id: defaultUserId,
      email: 'admin@autozure.local',
      name: 'Admin User',
      passwordHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Seed default workspace
    this.workspaces.set(defaultWorkspaceId, {
      id: defaultWorkspaceId,
      name: 'Default Workspace',
      slug: 'default-workspace',
      ownerId: defaultUserId,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    this.workspaceMembers.set(`${defaultWorkspaceId}:${defaultUserId}`, {
      workspaceId: defaultWorkspaceId,
      userId: defaultUserId,
      role: 'owner',
    });

    // Seed a sample workflow
    const sampleWfId = 'wf-sample-welcome';
    this.workflows.set(sampleWfId, {
      id: sampleWfId,
      workspaceId: defaultWorkspaceId,
      name: 'Welcome & Getting Started Pipeline',
      description: 'A pre-configured demo flow demonstrating triggers, variable setting, and data inspection.',
      status: 'active',
      active: true,
      createdBy: defaultUserId,
      createdAt: new Date(),
      updatedAt: new Date(),
      graph: {
        nodes: [
          {
            id: 'node-trigger-1',
            type: 'trigger.manual',
            position: { x: 80, y: 200 },
            data: {
              type: 'trigger.manual',
              label: 'Manual Trigger',
              category: 'triggers',
              icon: 'Play',
              color: '#ffffff',
              parameters: {
                data: JSON.stringify({ message: 'Hello from AutoZure!' }),
              },
            },
          },
          {
            id: 'node-var-2',
            type: 'data.setVariable',
            position: { x: 480, y: 200 },
            data: {
              type: 'data.setVariable',
              label: 'Set Parameters',
              category: 'data',
              icon: 'Variable',
              color: '#ffffff',
              parameters: {
                assignments: JSON.stringify({ environment: 'local', status: 'ready', counter: 42 }),
                keepOriginal: true,
              },
            },
          },
          {
            id: 'node-debug-3',
            type: 'util.debug',
            position: { x: 880, y: 200 },
            data: {
              type: 'util.debug',
              label: 'Inspect Output',
              category: 'utils',
              icon: 'Bug',
              color: '#ffffff',
              parameters: {
                label: 'Sample Output Inspection',
              },
            },
          },
        ],
        edges: [
          {
            id: 'edge-1-2',
            source: 'node-trigger-1',
            target: 'node-var-2',
            sourceHandle: 'output',
            targetHandle: 'input',
            type: 'smoothstep',
            animated: true,
          },
          {
            id: 'edge-2-3',
            source: 'node-var-2',
            target: 'node-debug-3',
            sourceHandle: 'output',
            targetHandle: 'input',
            type: 'smoothstep',
            animated: true,
          },
        ],
      },
    });
  }
}

export const memoryStore = new MemoryStore();
