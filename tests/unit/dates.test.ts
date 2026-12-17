import { describe, expect, it } from 'vitest';
import { addDays, allowedRange, formatDay, isAllowed, tomorrow, zurichToday } from '../../src/lib/dates';

// 2026-12-17 10:00 Zurich (CET = UTC+1)
const NOON = new Date('2026-12-17T09:00:00Z');

describe('dates', () => {
  it('range is today … today+7 (inclusive)', () => {
    expect(allowedRange(NOON)).toEqual({ min: '2026-12-17', max: '2026-12-24' });
  });

  it('accepts the 8 allowed days and rejects yesterday and day +8', () => {
    for (let i = 0; i <= 7; i++) expect(isAllowed(addDays('2026-12-17', i), NOON)).toBe(true);
    expect(isAllowed('2026-12-16', NOON)).toBe(false);
    expect(isAllowed('2026-12-25', NOON)).toBe(false);
  });

  it('rejects malformed and impossible dates', () => {
    expect(isAllowed('', NOON)).toBe(false);
    expect(isAllowed('17.12.2026', NOON)).toBe(false);
    expect(isAllowed('2027-02-31', new Date('2027-02-25T10:00:00Z'))).toBe(false);
  });

  it('uses the Zurich calendar day, not UTC: 23:30 Zurich is still "today" (22:30 UTC) and 00:30 Zurich is already tomorrow (23:30 UTC)', () => {
    expect(zurichToday(new Date('2026-12-17T22:30:00Z'))).toBe('2026-12-17');
    expect(tomorrow(new Date('2026-12-17T22:30:00Z'))).toBe('2026-12-18');
    expect(zurichToday(new Date('2026-12-17T23:30:00Z'))).toBe('2026-12-18');
    expect(tomorrow(new Date('2026-12-17T23:30:00Z'))).toBe('2026-12-19');
  });

  it('summer time: 00:30 CEST is still the previous day in UTC but the new day in Zurich', () => {
    expect(zurichToday(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02');
  });

  it('survives the March DST change and month/year rollovers', () => {
    const before = new Date('2026-03-25T12:00:00Z');
    expect(allowedRange(before)).toEqual({ min: '2026-03-25', max: '2026-04-01' }); // clocks change 29 Mar
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('formats a day for display', () => {
    expect(formatDay('2026-12-18')).toBe('Fri 18 Dec');
  });
});
