import { describe, expect, it } from 'vitest';

import {
  formatTimestamp,
  nextDailyReset,
  nextWeeklyBudgetReset,
  timeZoneSchema,
} from '../src/index.js';

const timeZoneName = undefined;

describe('local time display', () => {
  it('renders the same instant across a date boundary', () => {
    const instant = Date.parse('2026-12-07T00:00:00Z') / 1_000;
    expect(formatTimestamp(instant, { timeZone: 'Asia/Bangkok', timeZoneName })).toBe(
      formatTimestamp(instant + 7 * 3_600, { timeZone: 'UTC', timeZoneName }),
    );
    expect(formatTimestamp(instant, { timeZone: 'America/New_York', timeZoneName })).toBe(
      formatTimestamp(instant - 5 * 3_600, { timeZone: 'UTC', timeZoneName }),
    );
  });

  it('preserves the weekly reset instant across daylight saving time', () => {
    const winter = nextWeeklyBudgetReset(new Date('2026-03-02T00:00:00Z'));
    const summer = nextWeeklyBudgetReset(new Date('2026-03-08T23:00:00Z'));
    expect(winter).toBe(Date.parse('2026-03-09T00:00:00Z') / 1_000);
    expect(summer).toBe(winter);
    const previous = nextWeeklyBudgetReset(new Date('2026-03-01T12:00:00Z'));
    expect(formatTimestamp(previous, { timeZone: 'America/New_York', timeZoneName })).toBe(
      formatTimestamp(previous - 5 * 3_600, { timeZone: 'UTC', timeZoneName }),
    );
    expect(formatTimestamp(summer, { timeZone: 'America/New_York', timeZoneName })).toBe(
      formatTimestamp(summer - 4 * 3_600, { timeZone: 'UTC', timeZoneName }),
    );
    expect(nextDailyReset(summer - 1)).toBe(summer);
  });

  it('validates browser zone names before using them in server-side formatting', () => {
    expect(timeZoneSchema.parse('Asia/Bangkok')).toBe('Asia/Bangkok');
    expect(timeZoneSchema.parse('Invalid/Zone')).toBeUndefined();
  });
});
