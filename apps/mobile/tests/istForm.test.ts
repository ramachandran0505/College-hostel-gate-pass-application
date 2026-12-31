import {
  deriveQrMatrix,
  formatDurationCompact,
  formatIstInputParts,
  parseIstDateTimeToUtcIso,
  sanitizeGateIdInput,
} from '../src/utils/istForm';

describe('Mobile IST Form, Gate Sanitization, and QR Matrix Utils', () => {
  test('converts valid IST wall date/time to strict UTC ISO-8601 (UTC+05:30)', () => {
    const res = parseIstDateTimeToUtcIso('2026-12-30', '22:30');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.iso).toBe('2026-12-30T17:00:00.000Z');
      expect(formatIstInputParts(res.iso)).toEqual({
        dateStr: '2026-12-30',
        timeStr: '22:30',
      });
    }
  });

  test('rejects invalid calendar dates and malformed IST times cleanly', () => {
    const feb30 = parseIstDateTimeToUtcIso('2026-02-30', '10:00');
    expect(feb30.ok).toBe(false);

    const badHour = parseIstDateTimeToUtcIso('2026-12-30', '25:10');
    expect(badHour.ok).toBe(false);

    const badFormat = parseIstDateTimeToUtcIso('30-12-2026', '10:00');
    expect(badFormat.ok).toBe(false);
  });

  test('formats durations and sanitizes guard gate identifiers cleanly', () => {
    expect(formatDurationCompact(45 * 60_000)).toBe('45m');
    expect(formatDurationCompact(150 * 60_000)).toBe('2h 30m');
    expect(formatDurationCompact(27 * 3_600_000)).toBe('1d 3h');

    expect(sanitizeGateIdInput(' main-gate 02 ')).toBe('MAIN_GATE_02');
    expect(sanitizeGateIdInput('north.gate$1')).toBe('NORTH_GATE_1');
  });

  test('derives square boolean QR matrix with quiet finder structure', () => {
    const matrix = deriveQrMatrix('v1.samplePayload.abcdef');
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(matrix.rows.length).toBe(matrix.size);
    for (const row of matrix.rows) {
      expect(row.length).toBe(matrix.size);
    }
    // Top-left 7x7 finder pattern corners are always dark modules
    expect(matrix.rows[0]?.[0]).toBe(true);
    expect(matrix.rows[0]?.[6]).toBe(true);
    expect(matrix.rows[6]?.[0]).toBe(true);
  });
});
