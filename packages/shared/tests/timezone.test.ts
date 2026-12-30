import { formatIstDateTime, getIstDateKey, getIstMinutesOfDay } from '../src';

describe('UTC to IST Timezone Utilities', () => {
  it('formats UTC timestamps in IST (UTC+05:30)', () => {
    const formatted = formatIstDateTime('2026-12-30T16:00:00.000Z');
    expect(formatted).toContain('2026');
    expect(formatted).toContain('9:30');
    expect(formatted.toLowerCase()).toContain('pm');
    expect(formatted.endsWith('IST')).toBe(true);
  });

  it('computes IST minutes of day accurately across midnight boundaries', () => {
    // 16:00 UTC === 21:30 IST (curfew start) === 1290 minutes
    expect(getIstMinutesOfDay('2026-12-30T16:00:00.000Z')).toBe(21 * 60 + 30);
    // 00:00 UTC === 05:30 IST (curfew end) === 330 minutes
    expect(getIstMinutesOfDay('2026-12-30T00:00:00.000Z')).toBe(5 * 60 + 30);
  });

  it('computes IST calendar date key across UTC midnight', () => {
    // 2026-12-30T19:00:00.000Z === 2026-12-31 00:30 IST
    expect(getIstDateKey('2026-12-30T19:00:00.000Z')).toBe('2026-12-31');
  });
});
