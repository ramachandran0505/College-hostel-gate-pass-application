import { CHGPS_DISPLAY_TIMEZONE } from '@chgps/shared';
import QRCode from 'qrcode';

const IST_OFFSET_MS = 330 * 60_000;

export function formatIstInputParts(input: Date | string): { dateStr: string; timeStr: string } {
  const date = input instanceof Date ? input : new Date(input);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHGPS_DISPLAY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hourNum = Number(get('hour')) % 24;
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    timeStr: `${String(hourNum).padStart(2, '0')}:${get('minute')}`,
  };
}

/**
 * Converts user-entered IST wall date (YYYY-MM-DD) & time (HH:mm) to strict UTC ISO-8601.
 */
export function parseIstDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
): { ok: true; iso: string; date: Date } | { ok: false; error: string } {
  const dMatch = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dMatch) {
    return { ok: false, error: 'Use YYYY-MM-DD format for IST date' };
  }
  const tMatch = timeStr.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!tMatch) {
    return { ok: false, error: 'Use 24h HH:mm format for IST time' };
  }

  const year = Number(dMatch[1]);
  const month = Number(dMatch[2]);
  const day = Number(dMatch[3]);
  const hour = Number(tMatch[1]);
  const minute = Number(tMatch[2]);

  const utcWallCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  if (
    utcWallCheck.getUTCFullYear() !== year ||
    utcWallCheck.getUTCMonth() !== month - 1 ||
    utcWallCheck.getUTCDate() !== day
  ) {
    return { ok: false, error: 'Calendar date does not exist' };
  }

  const actualUtc = new Date(utcWallCheck.getTime() - IST_OFFSET_MS);
  return { ok: true, iso: actualUtc.toISOString(), date: actualUtc };
}

export function formatDurationCompact(ms: number): string {
  const absMins = Math.max(0, Math.round(Math.abs(ms) / 60_000));
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  return `${mins}m`;
}

export function sanitizeGateIdInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .slice(0, 64);
}

export function generateClientUuidV4(): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface QrMatrixModel {
  size: number;
  rows: boolean[][];
}

export function deriveQrMatrix(value: string): QrMatrixModel {
  const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const rows: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) {
      row.push(Boolean(qr.modules.get(r, c)));
    }
    rows.push(row);
  }
  return { size, rows };
}
