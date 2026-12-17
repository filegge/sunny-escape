/**
 * Hits the REAL public APIs with the app's own URL builders and parsers.
 * Run locally (needs internet):  npm run smoke
 * Purpose: confirm the hand-entered destination data and that the API response shapes still match the parsers.
 * Reference start: Zürich HB (a public place, not anyone's address).
 */
import { describe, expect, it } from 'vitest';
import { DESTINATIONS } from '../../src/data/destinations';
import { addDays, zurichToday } from '../../src/lib/dates';
import { geocode, nearestStation } from '../../src/lib/geocode';
import { fetchParking } from '../../src/lib/parking';
import { fetchCarMinutes } from '../../src/lib/routing';
import { fastest, fetchConnections, mapLimit } from '../../src/lib/trains';
import { fetchSunHours } from '../../src/lib/weather';

const date = addDays(zurichToday(), 1);
const REF = { lat: 47.3779, lon: 8.5403, station: 'Zürich HB' };

describe('live APIs', () => {
  it('geocoding + nearest station work', async () => {
    const p = await geocode('Zürich Hauptbahnhof');
    expect(p).not.toBeNull();
    expect(await nearestStation(p!.lat, p!.lon)).toMatch(/Zürich/);
  });

  it('forecast: one request, a value for every destination', async () => {
    const sun = await fetchSunHours([REF, ...DESTINATIONS.map((d) => d.sunPoint)], date);
    expect(sun).toHaveLength(DESTINATIONS.length + 1);
    console.log(`\nSun 10–16h on ${date}: Zürich ${sun[0]?.toFixed(1)} h`);
    DESTINATIONS.forEach((d, i) => console.log(`  ${d.name.padEnd(22)} ${sun[i + 1]?.toFixed(1) ?? 'n/a'} h`));
    expect(sun.filter((s) => s === null)).toHaveLength(0);
  });

  it('OSRM: every car point is routable', async () => {
    const car = await fetchCarMinutes(REF, DESTINATIONS.map((d) => d.carPoint));
    console.log('\nCar minutes from Zürich HB (free-flow):');
    DESTINATIONS.forEach((d, i) => console.log(`  ${d.name.padEnd(22)} ${car[i] ?? '–'}`));
    expect(car.filter((c) => c === null)).toHaveLength(0);
  });

  it('SBB timetable: every destination station name resolves to connections', async () => {
    const out = await mapLimit(DESTINATIONS, 3, (d) => fetchConnections(REF.station, d.station, date));
    const bad: string[] = [];
    console.log('\nFastest train from Zürich HB:');
    out.forEach((r, i) => {
      const d = DESTINATIONS[i]!;
      if ('error' in r) return void bad.push(`${d.name}: ${r.error.message}`);
      console.log(`  ${d.name.padEnd(22)} ${fastest(r) ?? '–'} min`);
      if (!r.length) bad.push(`${d.name}: no connections for "${d.station}"`);
    });
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('Overpass: finds car parks around a popular destination', async () => {
    const lots = await fetchParking(DESTINATIONS.find((d) => d.id === 'rigi')!.carPoint);
    console.log('\nRigi parking:', lots);
    expect(lots.length).toBeGreaterThan(0);
  });
});
