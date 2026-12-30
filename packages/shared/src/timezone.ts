export const CHGPS_DISPLAY_TIMEZONE = 'Asia/Kolkata';

function toValidDate(input: Date | string): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date input: ${String(input)}`);
  }
  return date;
}

/**
 * Formats a UTC Date or ISO-8601 string into IST (`Asia/Kolkata`, UTC+05:30) for UI display.
 */
export function formatIstDateTime(input: Date | string): string {
  const date = toValidDate(input);
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: CHGPS_DISPLAY_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

/**
 * Returns minutes since midnight (0..1439) in `Asia/Kolkata` (IST) for curfew rule checks.
 */
export function getIstMinutesOfDay(input: Date | string): number {
  const date = toValidDate(input);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CHGPS_DISPLAY_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

/**
 * Returns `YYYY-MM-DD` calendar date in `Asia/Kolkata` (IST) for blackout & daily reporting.
 */
export function getIstDateKey(input: Date | string): string {
  const date = toValidDate(input);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHGPS_DISPLAY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${year}-${month}-${day}`;
}
