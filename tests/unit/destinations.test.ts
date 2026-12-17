import { describe, expect, it } from 'vitest';
import { DESTINATIONS } from '../../src/data/destinations';
import { haversineM } from '../../src/lib/geo';

// Switzerland + a margin for the Black Forest, Lake Constance and Vorarlberg
const BOX = { latMin: 45.7, latMax: 48.2, lonMin: 5.9, lonMax: 10.6 };

describe('destination data integrity', () => {
  it('has a sensible number of entries', () => {
    expect(DESTINATIONS.length).toBeGreaterThanOrEqual(40);
  });
  it('ids are unique and URL-safe; names are unique', () => {
    const ids = DESTINATIONS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toMatch(/^[a-z0-9-]+$/));
    expect(new Set(DESTINATIONS.map((x) => x.name)).size).toBe(ids.length);
  });
  it.each(DESTINATIONS.map((x) => [x.id, x] as const))('%s: coordinates in the region, station named, car point near sun point', (_id, x) => {
    for (const p of [x.sunPoint, x.carPoint]) {
      expect(p.lat).toBeGreaterThan(BOX.latMin);
      expect(p.lat).toBeLessThan(BOX.latMax);
      expect(p.lon).toBeGreaterThan(BOX.lonMin);
      expect(p.lon).toBeLessThan(BOX.lonMax);
    }
    expect(x.sunPoint.elev).toBeGreaterThan(100);
    expect(x.sunPoint.elev).toBeLessThan(3500);
    expect(x.station.length).toBeGreaterThan(2);
    expect(haversineM(x.sunPoint, x.carPoint)).toBeLessThan(15_000);
  });
  it('every destination is a plausible day trip from Zürich (straight line ≤ 250 km)', () => {
    const zurichHB = { lat: 47.3779, lon: 8.5403 };
    for (const x of DESTINATIONS) {
      const km = haversineM(zurichHB, x.carPoint) / 1000;
      expect(km, x.id).toBeGreaterThan(5);
      expect(km, x.id).toBeLessThan(250);
    }
  });
});
