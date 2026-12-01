import { z } from 'zod';

const secondsPerDay = 86_400;

export const timeZoneSchema = z
  .string()
  .max(100)
  .transform((value) => {
    try {
      return new Intl.DateTimeFormat(undefined, { timeZone: value }).resolvedOptions().timeZone;
    } catch {
      return undefined;
    }
  });

export const timeZoneQuerySchema = z.object({
  timeZone: timeZoneSchema.optional().catch(undefined),
});

/** Formats a Unix instant in the viewer's locale and device time zone by default. */
export function formatTimestamp(
  timestamp: number | bigint,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const date = new Date(Number(timestamp) * 1_000);
  if (!Number.isFinite(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
    ...options,
  }).format(date);
}

/** The server's daily request limits reset at UTC midnight. */
export function nextDailyReset(now = Date.now() / 1_000): number {
  return (Math.floor(now / secondsPerDay) + 1) * secondsPerDay;
}
