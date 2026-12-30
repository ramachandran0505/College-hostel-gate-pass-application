import type { PassStatus } from './enums';

/**
 * Deterministic 8-state Gate Pass finite state machine transitions.
 * Overdue/late-return indicators (`markedOverdueAt`, `isLateReturn`, `lateByMinutes`)
 * remain preserved on `COMPLETED` passes rather than encoding late-return history in `status`.
 */
export const GATE_PASS_TRANSITIONS: Record<PassStatus, readonly PassStatus[]> = {
  PENDING: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['CANCELLED', 'EXPIRED', 'CHECKED_OUT'],
  REJECTED: [],
  CANCELLED: [],
  CHECKED_OUT: ['COMPLETED', 'OVERDUE'],
  COMPLETED: [],
  EXPIRED: [],
  OVERDUE: ['COMPLETED'],
};

export const TERMINAL_PASS_STATUSES: readonly PassStatus[] = [
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'EXPIRED',
];

export const ACTIVE_PASS_STATUSES: readonly PassStatus[] = [
  'PENDING',
  'APPROVED',
  'CHECKED_OUT',
  'OVERDUE',
];

export const OUTSIDE_PASS_STATUSES: readonly PassStatus[] = ['CHECKED_OUT', 'OVERDUE'];

export function isTerminalPassStatus(status: PassStatus): boolean {
  return TERMINAL_PASS_STATUSES.includes(status);
}

export function canTransitionPassStatus(from: PassStatus, to: PassStatus): boolean {
  return GATE_PASS_TRANSITIONS[from].includes(to);
}

export function assertPassTransition(from: PassStatus, to: PassStatus): void {
  if (!canTransitionPassStatus(from, to)) {
    throw new Error(`Invalid gate pass state transition from ${from} to ${to}`);
  }
}
