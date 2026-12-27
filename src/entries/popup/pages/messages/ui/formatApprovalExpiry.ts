import { time } from '@storesjs/stores';

import { i18n } from '~/core/languages';

const units = [
  [time.days(365), 'simulation.event_row.duration.year'],
  [time.days(30), 'simulation.event_row.duration.month'],
  [time.weeks(1), 'simulation.event_row.duration.week'],
  [time.days(1), 'simulation.event_row.duration.day'],
  [time.hours(1), 'simulation.event_row.duration.hour'],
  [time.minutes(1), 'simulation.event_row.duration.minute'],
] as const;

/**
 * Formats a remaining duration for the approval badge.
 * The timestamp is the last valid Unix second, not a duration.
 */
export function formatApprovalExpiry(timestamp: number): string {
  const remaining = time.seconds(timestamp) - Date.now();
  const locale = i18n.locale.replace('_', '-');

  for (const [size, unit] of units) {
    if (remaining < size) continue;
    const formatter = new Intl.NumberFormat(locale, {
      notation: 'compact',
      maximumFractionDigits: size >= time.days(30) ? 1 : 0,
    });
    return i18n
      .t(unit, { duration: formatter.format(remaining / size) })
      .toLocaleUpperCase(locale);
  }

  return i18n
    .t('simulation.event_row.duration.under_minute')
    .toLocaleUpperCase(locale);
}
