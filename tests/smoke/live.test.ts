/**
 * Hits the REAL public APIs with the app's own code, and checks the generated dataset (public/spots.json).
 * Run locally (needs internet):  npm run smoke      (build the dataset first with `npm run discover`)
 * Reference start: Zürich HB (a public place, not anyone's address).
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addDays, zurichToday } from '../../src/lib/dates';
import { haversineM } from '../../src/lib/geo';
import { geocode, nearestStation } from '../../src/lib/geocode';
import { fetchParking } from '../../src/lib/parking';
import { runSearch } from '../../src/lib/search';
import { approach, decodeSpots, SPOT_TYPES, type Spot } from '../../src/lib/spots';

const date = addDays(zurichToday(), 1);
const REF = { lat: 47.3779, lon: 8.5403, station: 'Zürich HB' };
const FILE = 'public/spots.json';
const spots: Spot[] = existsSync(FILE) ? decodeSpots(JSON.parse(readFileSync(FILE, 'utf8'))) : [];

describe('dataset (public/spots.json)', () => {
  it('exists and is large and varied', () => {
    expect(spots.length, 'run `npm run discover` first').toBeGreaterThan(3000);
    const by = Object.fromEntries(SPOT_TYPES.map((t) => [t, spots.filter((s) => s.type === t).length]));
    console.log('spots by type', by);
    for (const t of SPOT_TYPES) expect(by[t], t).toBeGreaterThan(20);
  });
  it('every spot has a public car park within 3 km and sane elevations', () => {
    for (const s of spots) {
      expect(haversineM(s, s.park), s.name).toBeLessThanOrEqual(3000);
      expect(s.ele, s.name).toBeLessThanOrEqual(2200);
      expect(s.park.ele).toBeGreaterThan(0);
    }
  });
  it('Hundwiler Höhi is in, with a car park', () => {
    const h = spots.find((s) => /hundwiler h/i.test(s.name));
    expect(h, 'Hundwiler Höhi').toBeDefined();
    const a = approach(h!);
    console.log(`Hundwiler Höhi ${h!.ele} m · car park "${h!.park.name ?? '(unnamed)'}" (${h!.park.fee}) ${a.distM} m away, +${a.climbM} m, ≈${a.walkMin} min`);
    expect(h!.ele).toBeGreaterThan(1250);
    expect(h!.ele).toBeLessThan(1350);
  });
});

describe('live APIs', () => {
  it('geocoding + nearest station work', async () => {
    const p = await geocode('Zürich Hauptbahnhof');
    expect(p).not.toBeNull();
    expect(await nearestStation(p!.lat, p!.lon)).toMatch(/Zürich/);
  });

  it('Overpass answers a parking query', async () => {
    const h = spots.find((s) => /hundwiler h/i.test(s.name));
    const lots = await fetchParking(h?.park ?? REF);
    console.log('parking near the paired car park:', lots);
    expect(Array.isArray(lots)).toBe(true);
  });

  it('a full search from Zürich HB works end to end', async () => {
    const r = await runSearch({ lat: REF.lat, lon: REF.lon, station: REF.station }, date, spots, (m) => console.log(' ·', m));
    console.log(`\n${date}: ${r.state}, Zürich ${r.homeSun.toFixed(1)} h of sun`);
    if (r.state === 'results') {
      for (const [i, it] of r.items.entries()) {
        console.log(`${i + 1}. ${it.spot.name} (${it.spot.type}, ${it.spot.ele} m, near ${it.spot.near}) ${it.sunHours.toFixed(1)} h sun · car ${it.carMin ?? '–'} min · train ${it.trainMin ?? '–'} min · park ${it.spot.park.name ?? '?'} (${it.spot.park.fee})`);
      }
      expect(r.items.length).toBeGreaterThan(0);
    }
    expect(['stay-home', 'none', 'results']).toContain(r.state);
  });
});
