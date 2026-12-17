import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildUrl, parse, sunHoursInWindow } from '../../src/lib/weather';

const multi = JSON.parse(readFileSync('tests/fixtures/openmeteo-multi.json', 'utf8'));
const DAY = '2026-12-18';

describe('sunHoursInWindow', () => {
  it('window 10–16 sums stamps 11:00…16:00 (each stamp covers the PRECEDING hour)', () => {
    const [home, rigi] = parse(multi, 2);
    // home: 10:00 stamp (=09–10h) and 17:00 stamp (=16–17h) are outside the window → 0 h
    expect(sunHoursInWindow(home!, DAY)).toBe(0);
    // rigi: 11,12,13 full + 14 half + 15 null + 16 full = 4.5 h (10:00 and 17:00 stamps excluded)
    expect(sunHoursInWindow(rigi!, DAY)).toBe(4.5);
  });

  it('ignores other days', () => {
    const [, rigi] = parse(multi, 2);
    expect(sunHoursInWindow(rigi!, '2026-12-19')).toBeNull();
  });

  it('returns null when the window holds no data at all', () => {
    expect(sunHoursInWindow({ time: [`${DAY}T12:00`], sunshine_duration: [null] }, DAY)).toBeNull();
  });

  it('respects a custom window', () => {
    const h = { time: [`${DAY}T08:00`, `${DAY}T09:00`, `${DAY}T10:00`], sunshine_duration: [3600, 3600, 1800] };
    expect(sunHoursInWindow(h, DAY, 7, 9)).toBe(2); // stamps 08, 09
  });
});

describe('parse', () => {
  it('accepts an array for many locations and an object for one', () => {
    expect(parse(multi, 2)).toHaveLength(2);
    expect(parse(multi[0], 1)).toHaveLength(1);
  });
  it('throws on a count mismatch or missing hourly data', () => {
    expect(() => parse(multi, 3)).toThrow(/expected 3/);
    expect(() => parse([{}], 1)).toThrow(/hourly/);
  });
});

describe('buildUrl', () => {
  it('lists home first and keeps commas literal', () => {
    const url = buildUrl([{ lat: 47.4115, lon: 8.5455, elev: 440 }, { lat: 47.0567, lon: 8.4856, elev: 1797 }], DAY);
    expect(url).toContain('latitude=47.4115,47.0567');
    expect(url).toContain('longitude=8.5455,8.4856');
    expect(url).toContain('elevation=440,1797');
    expect(url).toContain('timezone=Europe%2FZurich');
    expect(url).toContain(`start_date=${DAY}&end_date=${DAY}`);
    expect(url).toContain('hourly=sunshine_duration');
  });
  it('omits elevation entirely when any point lacks it', () => {
    expect(buildUrl([{ lat: 1, lon: 2 }, { lat: 3, lon: 4, elev: 100 }], DAY)).not.toContain('elevation');
  });
});
