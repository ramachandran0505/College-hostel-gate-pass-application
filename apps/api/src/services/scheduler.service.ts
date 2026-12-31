import crypto from 'crypto';
import { SchedulerLockModel } from '../models';
import { nowUtc } from '../utils/clock';
import { syncLazyPassExpiriesAndOverdue } from './gatePass.service';

const GATE_PASS_SWEEP_LOCK_KEY = 'gate-pass-expiry-overdue-sweep';

export interface SchedulerSweepResult {
  skippedBecauseLocked: boolean;
  expiredCount: number;
  overdueCount: number;
}

async function tryAcquireSweepLock(
  ownerId: string,
  now: Date,
  lockTtlMs: number,
): Promise<boolean> {
  const lockedUntil = new Date(now.getTime() + lockTtlMs);
  try {
    const acquired = await SchedulerLockModel.findOneAndUpdate(
      {
        lockKey: GATE_PASS_SWEEP_LOCK_KEY,
        $or: [{ lockedUntil: { $lt: now } }, { ownerId }],
      },
      {
        $set: {
          ownerId,
          lockedUntil,
          lastRunAt: now,
        },
        $setOnInsert: {
          lockKey: GATE_PASS_SWEEP_LOCK_KEY,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    return Boolean(acquired && acquired.ownerId === ownerId);
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      return false;
    }
    throw err;
  }
}

async function releaseSweepLock(ownerId: string): Promise<void> {
  await SchedulerLockModel.updateOne(
    { lockKey: GATE_PASS_SWEEP_LOCK_KEY, ownerId },
    { $set: { lockedUntil: new Date(0) } },
  );
}

/**
 * Multi-instance-safe, idempotent scheduled sweep marking expired APPROVED passes
 * and overdue CHECKED_OUT passes.
 */
export async function runGatePassSweep(options?: {
  now?: Date;
  ownerId?: string;
  lockTtlMs?: number;
}): Promise<SchedulerSweepResult> {
  const now = options?.now ?? nowUtc();
  const ownerId =
    options?.ownerId ?? `worker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const lockTtlMs = options?.lockTtlMs ?? 45_000;

  const acquired = await tryAcquireSweepLock(ownerId, now, lockTtlMs);
  if (!acquired) {
    return { skippedBecauseLocked: true, expiredCount: 0, overdueCount: 0 };
  }

  try {
    const { expiredCount, overdueCount } = await syncLazyPassExpiriesAndOverdue({ now });
    return {
      skippedBecauseLocked: false,
      expiredCount,
      overdueCount,
    };
  } finally {
    await releaseSweepLock(ownerId);
  }
}

let activeInterval: NodeJS.Timeout | null = null;

export function startGatePassScheduler(intervalMs: number): void {
  if (activeInterval) return;
  activeInterval = setInterval(() => {
    void runGatePassSweep().catch((err: unknown) => {
      console.error('[chgps-scheduler] sweep error:', err);
    });
  }, intervalMs);
  activeInterval.unref();
}

export function stopGatePassScheduler(): void {
  if (activeInterval) {
    clearInterval(activeInterval);
    activeInterval = null;
  }
}
