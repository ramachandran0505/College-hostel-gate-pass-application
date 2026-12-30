import {
  ACTIVE_PASS_STATUSES,
  GATE_PASS_TRANSITIONS,
  PASS_STATUSES,
  TERMINAL_PASS_STATUSES,
  assertPassTransition,
  canTransitionPassStatus,
  isTerminalPassStatus,
} from '../src';

describe('Gate Pass FSM', () => {
  it('defines transitions for all 8 pass statuses', () => {
    expect(Object.keys(GATE_PASS_TRANSITIONS).sort()).toEqual([...PASS_STATUSES].sort());
  });

  it('allows valid lifecycle transitions including OVERDUE -> COMPLETED', () => {
    expect(canTransitionPassStatus('PENDING', 'APPROVED')).toBe(true);
    expect(canTransitionPassStatus('PENDING', 'REJECTED')).toBe(true);
    expect(canTransitionPassStatus('PENDING', 'CANCELLED')).toBe(true);
    expect(canTransitionPassStatus('APPROVED', 'CHECKED_OUT')).toBe(true);
    expect(canTransitionPassStatus('APPROVED', 'EXPIRED')).toBe(true);
    expect(canTransitionPassStatus('APPROVED', 'CANCELLED')).toBe(true);
    expect(canTransitionPassStatus('CHECKED_OUT', 'COMPLETED')).toBe(true);
    expect(canTransitionPassStatus('CHECKED_OUT', 'OVERDUE')).toBe(true);
    expect(canTransitionPassStatus('OVERDUE', 'COMPLETED')).toBe(true);
  });

  it('blocks illegal transitions from terminal states and bypasses', () => {
    expect(canTransitionPassStatus('PENDING', 'CHECKED_OUT')).toBe(false);
    expect(canTransitionPassStatus('EXPIRED', 'CHECKED_OUT')).toBe(false);
    expect(canTransitionPassStatus('COMPLETED', 'CHECKED_OUT')).toBe(false);
    expect(canTransitionPassStatus('CHECKED_OUT', 'CANCELLED')).toBe(false);
    expect(() => assertPassTransition('REJECTED', 'APPROVED')).toThrow(
      'Invalid gate pass state transition',
    );
  });

  it('partitions active and terminal statuses cleanly', () => {
    for (const status of TERMINAL_PASS_STATUSES) {
      expect(isTerminalPassStatus(status)).toBe(true);
      expect(GATE_PASS_TRANSITIONS[status]).toEqual([]);
      expect(ACTIVE_PASS_STATUSES).not.toContain(status);
    }
    for (const status of ACTIVE_PASS_STATUSES) {
      expect(isTerminalPassStatus(status)).toBe(false);
    }
  });
});
