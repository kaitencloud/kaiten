import {
  DEFAULT_DATE_OPTIONS,
  formatDate,
  formatDateTime,
} from '@/lib/format-date';

/** A day as the console writes dates, read in UTC whatever the zone of the machine. */
export const formatUtcDay = (iso: string) =>
  formatDate(iso, { ...DEFAULT_DATE_OPTIONS, timeZone: 'UTC' });

/** A moment, to the minute, read in UTC. */
export const formatUtcMoment = (iso: string) =>
  formatDateTime(iso, {
    ...DEFAULT_DATE_OPTIONS,
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone: 'UTC',
  });
