import { eq, and } from 'drizzle-orm';
import { db, isDbConnected } from '../../db';
import { memoryStore, StoredCredential } from '../../db/memoryStore';
import { credentials } from '../../db/schema';
import { workspaceService } from '../workspaces/workspace.service';
import { encrypt, decrypt } from '../../lib/crypto';
import { NotFoundError } from '../../middleware/error.middleware';

export class CredentialService {
  async create(userId: string, workspaceId: string, data: {
    name: string;
    type: string;
    data: Record<string, string>;
  }) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor']);

    const { encryptedData, iv } = encrypt(JSON.stringify(data.data));

    if (!isDbConnected) {
      const id = `cred-${Date.now()}`;
      const cred: StoredCredential = {
        id,
        workspaceId,
        name: data.name,
        type: data.type,
        encryptedData,
        iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.credentials.set(id, cred);
      memoryStore.schedulePersist();
      return {
        id: cred.id,
        workspaceId: cred.workspaceId,
        name: cred.name,
        type: cred.type,
        createdAt: cred.createdAt,
        updatedAt: cred.updatedAt,
      };
    }

    const [cred] = await db.insert(credentials).values({
      workspaceId,
      name: data.name,
      type: data.type,
      encryptedData,
      iv,
      createdBy: userId,
    }).returning({
      id: credentials.id,
      workspaceId: credentials.workspaceId,
      name: credentials.name,
      type: credentials.type,
      createdAt: credentials.createdAt,
      updatedAt: credentials.updatedAt,
    });

    return cred;
  }

  async getAll(userId: string, workspaceId: string) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor', 'viewer']);
    if (!isDbConnected) {
      return Array.from(memoryStore.credentials.values())
        .filter(c => c.workspaceId === workspaceId)
        .map(({ encryptedData: _, iv: __, ...safe }) => safe);
    }
    return db.query.credentials.findMany({
      where: eq(credentials.workspaceId, workspaceId),
      columns: { encryptedData: false, iv: false },
    });
  }

  async getById(id: string, userId: string, workspaceId: string) {
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin', 'editor']);
    if (!isDbConnected) {
      const cred = memoryStore.credentials.get(id);
      if (!cred || cred.workspaceId !== workspaceId) throw new NotFoundError('Credential');
      return cred;
    }
    const cred = await db.query.credentials.findFirst({
      where: and(eq(credentials.id, id), eq(credentials.workspaceId, workspaceId)),
    });
    if (!cred) throw new NotFoundError('Credential');
    return cred;
  }

  /** Decrypt and return raw data — only for internal engine use */
  async getDecrypted(id: string, workspaceId: string): Promise<Record<string, string>> {
    if (!isDbConnected) {
      const cred = memoryStore.credentials.get(id);
      if (!cred || cred.workspaceId !== workspaceId) throw new NotFoundError('Credential');
      return JSON.parse(decrypt(cred.encryptedData, cred.iv));
    }
    const cred = await db.query.credentials.findFirst({
      where: and(eq(credentials.id, id), eq(credentials.workspaceId, workspaceId)),
    });
    if (!cred) throw new NotFoundError('Credential');
    return JSON.parse(decrypt(cred.encryptedData, cred.iv));
  }

  /** Build a merged credential key-value map for node execution inside a workspace */
  async getWorkspaceCredentialsMap(
    workspaceId: string,
    preferredCredentialId?: string
  ): Promise<Record<string, string>> {
    const records: Array<{ id: string; type: string; encryptedData: string; iv: string }> = !isDbConnected
      ? Array.from(memoryStore.credentials.values()).filter((c) => c.workspaceId === workspaceId)
      : await db.query.credentials.findMany({
          where: eq(credentials.workspaceId, workspaceId),
        });

    // Place the explicitly selected credential last so its fields override defaults
    const ordered = [...records].sort((a, b) => {
      if (a.id === preferredCredentialId) return 1;
      if (b.id === preferredCredentialId) return -1;
      return 0;
    });

    const merged: Record<string, string> = {};
    for (const rec of ordered) {
      try {
        const decrypted = JSON.parse(decrypt(rec.encryptedData, rec.iv)) as Record<string, string>;
        for (const [k, v] of Object.entries(decrypted)) {
          if (typeof v === 'string' && v.length > 0) {
            merged[k] = v;
          }
        }
        // Also expose primary secret by credential provider type (e.g. 'openai', 'anthropic', 'google-ai')
        const primary =
          decrypted.apiKey ||
          decrypted.token ||
          decrypted.secret ||
          decrypted.webhookUrl ||
          decrypted.url ||
          Object.values(decrypted).find((v) => typeof v === 'string' && v.length > 0);
        if (primary) {
          merged[rec.type] = primary;
        }
      } catch {
        // Skip credentials encrypted under a rotated key
      }
    }

    return merged;
  }

  async update(id: string, userId: string, workspaceId: string, data: {
    name?: string;
    data?: Record<string, string>;
  }) {
    await this.getById(id, userId, workspaceId);
    if (!isDbConnected) {
      const cred = memoryStore.credentials.get(id)!;
      if (data.name) cred.name = data.name;
      if (data.data) {
        const { encryptedData, iv } = encrypt(JSON.stringify(data.data));
        cred.encryptedData = encryptedData;
        cred.iv = iv;
      }
      cred.updatedAt = new Date();
      memoryStore.schedulePersist();
      return { id: cred.id, name: cred.name, type: cred.type, updatedAt: cred.updatedAt };
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name) updates.name = data.name;
    if (data.data) {
      const { encryptedData, iv } = encrypt(JSON.stringify(data.data));
      updates.encryptedData = encryptedData;
      updates.iv = iv;
    }
    const [updated] = await db.update(credentials)
      .set(updates)
      .where(eq(credentials.id, id))
      .returning({ id: credentials.id, name: credentials.name, type: credentials.type, updatedAt: credentials.updatedAt });
    return updated;
  }

  async delete(id: string, userId: string, workspaceId: string) {
    await this.getById(id, userId, workspaceId);
    await workspaceService.assertRole(workspaceId, userId, ['owner', 'admin']);
    if (!isDbConnected) {
      memoryStore.credentials.delete(id);
      memoryStore.schedulePersist();
      return;
    }
    await db.delete(credentials).where(eq(credentials.id, id));
  }
}

export const credentialService = new CredentialService();
