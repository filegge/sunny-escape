import { CONFIG } from '../config';

export const TZ = 'Europe/Zurich';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar date in Zurich as YYYY-MM-DD (independent of the browser's timezone). */
export function zurichToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Calendar arithmetic on YYYY-MM-DD strings (UTC maths, so DST can't shift the day). */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function tomorrow(now: Date = new Date()): string {
  return addDays(zurichToday(now), 1);
}

export function allowedRange(now: Date = new Date()): { min: string; max: string } {
  const min = zurichToday(now);
  return { min, max: addDays(min, CONFIG.maxDaysAhead) };
}

export function isAllowed(iso: string, now: Date = new Date()): boolean {
  if (!ISO.test(iso)) return false;
  const { min, max } = allowedRange(now);
  // YYYY-MM-DD compares correctly as a string.
  return iso >= min && iso <= max && addDays(iso, 0) === iso; // last check rejects 2026-02-31
}

/** "Fri 18 Dec" */
export function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}
