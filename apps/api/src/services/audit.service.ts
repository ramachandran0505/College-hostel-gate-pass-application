import type { AuditAction } from '@chgps/shared';
import fs from 'fs/promises';
import type { ClientSession, Types } from 'mongoose';
import path from 'path';
import { env } from '../config/env';
import { AuditLogModel } from '../models';

const REDACTED_KEYS = new Set([
  'password',
  'currentpassword',
  'newpassword',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'tokenhash',
  'qrtoken',
  'secret',
  'authorization',
  'cookie',
]);

export function sanitizeAuditMetadata(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!input) return {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      result[key] = '[REDACTED]';
    } else if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      !(value instanceof Date)
    ) {
      result[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export interface AuditEventInput {
  actorId?: Types.ObjectId | string | null;
  actorRole?: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  hostelId?: Types.ObjectId | string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  session?: ClientSession | null;
  fallbackPath?: string;
}

async function appendToFallbackJournal(
  payload: Record<string, unknown>,
  fallbackPath: string,
): Promise<void> {
  await fs.mkdir(path.dirname(fallbackPath), { recursive: true });
  await fs.appendFile(fallbackPath, `${JSON.stringify(payload)}\n`, 'utf8');
}

/**
 * Persists an immutable AuditLog entry. When outside a MongoDB transaction, retries transiently
 * and writes to a durable JSONL recovery journal if persistence still fails.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<{
  persisted: boolean;
  recoveredViaJournal: boolean;
}> {
  const docPayload = {
    actorId: input.actorId ?? null,
    actorRole: input.actorRole ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    hostelId: input.hostelId ?? null,
    metadata: sanitizeAuditMetadata(input.metadata),
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
    createdAt: new Date(),
  };

  if (input.session) {
    await AuditLogModel.create([docPayload], { session: input.session });
    return { persisted: true, recoveredViaJournal: false };
  }

  const maxAttempts = 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await AuditLogModel.create(docPayload);
      return { persisted: true, recoveredViaJournal: false };
    } catch (err: unknown) {
      lastError = err;
    }
  }

  const fallbackPath = input.fallbackPath ?? env.AUDIT_FALLBACK_LOG_PATH;
  await appendToFallbackJournal(
    {
      ...docPayload,
      createdAt: docPayload.createdAt.toISOString(),
      failureReason: lastError instanceof Error ? lastError.message : 'Unknown audit write error',
    },
    fallbackPath,
  );
  console.error('[chgps-audit] persisted audit event to recovery journal after DB write failure');
  return { persisted: false, recoveredViaJournal: true };
}

/**
 * Replays any pending audit entries from the durable JSONL fallback journal back into MongoDB.
 */
export async function replayAuditFallbackJournal(
  fallbackPath: string = env.AUDIT_FALLBACK_LOG_PATH,
): Promise<{ replayed: number; remaining: number }> {
  let raw: string;
  try {
    raw = await fs.readFile(fallbackPath, 'utf8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { replayed: 0, remaining: 0 };
    }
    throw err;
  }

  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { replayed: 0, remaining: 0 };
  }

  const failedLines: string[] = [];
  let replayed = 0;

  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as {
        actorId?: string | null;
        actorRole?: string | null;
        action: AuditAction;
        entityType: string;
        entityId: string;
        hostelId?: string | null;
        metadata?: Record<string, unknown>;
        ipAddress?: string | null;
        userAgent?: string | null;
        createdAt?: string;
      };
      await AuditLogModel.create({
        actorId: parsed.actorId ?? null,
        actorRole: parsed.actorRole ?? null,
        action: parsed.action,
        entityType: parsed.entityType,
        entityId: parsed.entityId,
        hostelId: parsed.hostelId ?? null,
        metadata: sanitizeAuditMetadata(parsed.metadata),
        ipAddress: parsed.ipAddress ?? null,
        userAgent: parsed.userAgent ?? null,
        createdAt: typeof parsed.createdAt === 'string' ? new Date(parsed.createdAt) : new Date(),
      });
      replayed += 1;
    } catch {
      failedLines.push(line);
    }
  }

  if (failedLines.length === 0) {
    await fs.writeFile(fallbackPath, '', 'utf8');
  } else {
    await fs.writeFile(fallbackPath, `${failedLines.join('\n')}\n`, 'utf8');
  }

  return { replayed, remaining: failedLines.length };
}
