import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseElevation, parseSearch, parseStation, nearestStationUrl } from '../../src/lib/geocode';
import { parseParking, overpassQuery } from '../../src/lib/parking';
import { parseTable, tableUrl } from '../../src/lib/routing';
import { clock, connectionsUrl, fastest, fmtDuration, mapLimit, parseConnections, parseDuration, sbbLink } from '../../src/lib/trains';
import { haversineM } from '../../src/lib/geo';

const fx = (n: string) => JSON.parse(readFileSync(`tests/fixtures/${n}`, 'utf8'));

describe('routing', () => {
  it('builds lon,lat pairs with the start first', () => {
    const u = tableUrl({ lat: 47.4115, lon: 8.5455 }, [{ lat: 47.0498, lon: 8.5441 }]);
    expect(u).toContain('/driving/8.54550,47.41150;8.54410,47.04980?');
    expect(u).toContain('sources=0');
  });
  it('converts seconds → minutes and keeps unroutable as null', () => {
    expect(parseTable(fx('osrm-table.json'), 3)).toEqual([40, null, 150]);
  });
  it('throws on non-Ok codes and on length mismatch', () => {
    expect(() => parseTable({ code: 'InvalidQuery' }, 1)).toThrow(/OSRM/);
    expect(() => parseTable(fx('osrm-table.json'), 5)).toThrow(/expected 5/);
  });
});

describe('trains', () => {
  it('parses "00d01:23:00" style durations', () => {
    expect(parseDuration('00d01:23:00')).toBe(83);
    expect(parseDuration('01d16:53:00')).toBe(24 * 60 + 16 * 60 + 53);
    expect(parseDuration('garbage')).toBeNull();
    expect(parseDuration(undefined)).toBeNull();
  });
  it('parses connections: uses API transfers, falls back to counting rides (walks are not rides), drops rows without a departure', () => {
    const c = parseConnections(fx('connections.json'));
    expect(c).toHaveLength(3);
    expect(c[0]).toMatchObject({ durationMin: 105, transfers: 1, products: ['S 2', 'IR 26'] });
    expect(c[1]).toMatchObject({ transfers: 1 }); // 2 rides + 2 walks → 1 change
    expect(clock(c[0]!.dep)).toBe('08:07');
  });
  it('fastest() picks the shortest connection, null for none', () => {
    expect(fastest(parseConnections(fx('connections.json')))).toBe(105);
    expect(fastest([])).toBeNull();
  });
  it('throws on an unexpected payload', () => {
    expect(() => parseConnections({})).toThrow();
  });
  it('builds the API and SBB URLs', () => {
    const u = connectionsUrl('Zürich Oerlikon', 'Rigi Kulm', '2026-12-18', '08:00', 3);
    expect(u).toContain('from=Z%C3%BCrich+Oerlikon');
    expect(u).toContain('limit=3');
    const l = sbbLink('Zürich Oerlikon', 'Rigi Kulm', '2026-12-18', '08:00');
    expect(l).toContain('datum=18.12.2026');
    expect(l).toContain('zeit=08%3A00');
  });
  it('formats durations', () => {
    expect(fmtDuration(105)).toBe('1h 45');
    expect(fmtDuration(125)).toBe('2h 05');
    expect(fmtDuration(40)).toBe('40 min');
  });
  it('mapLimit never exceeds the concurrency limit, keeps order and turns throws into {error}', async () => {
    let live = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      if (n === 4) throw new Error('boom');
      return n * 2;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(out.map((o) => (typeof o === 'number' ? o : 'E'))).toEqual([2, 4, 6, 'E', 10, 12, 14]);
  });
});

describe('parking', () => {
  const centre = { lat: 47.0498, lon: 8.5441 };
  const lots = parseParking(fx('overpass.json'), centre, 5);

  it('drops private/customers-only lots and elements without geometry', () => {
    const names = lots.map((l) => l.name);
    expect(names).not.toContain('Staff only');
    expect(names).not.toContain('Migros');
    expect(names).not.toContain('No geometry');
  });
  it('sorts nearest first and caps at 5', () => {
    expect(lots).toHaveLength(5);
    expect(lots.map((l) => l.distanceM)).toEqual([...lots.map((l) => l.distanceM)].sort((a, b) => a - b));
    expect(lots[0]?.name).toBe('Arth-Goldau Bahnhof');
  });
  it('handles ways via `center`, missing/garbage capacity and fee tags', () => {
    const way = lots.find((l) => l.type === 'Multi-storey')!;
    expect(way).toMatchObject({ capacity: null, fee: 'no', name: null });
    expect(lots[0]).toMatchObject({ capacity: 120, fee: 'yes', type: 'Surface lot' });
    const garbage = lots.find((l) => l.lat === 47.053)!;
    expect(garbage).toMatchObject({ capacity: null, fee: 'unknown', type: 'Car park' });
    expect(lots.find((l) => l.lat === 47.056)?.capacity).toBeNull(); // capacity=0 is not useful
  });
  it('throws on bad payloads; query targets amenity=parking around the point', () => {
    expect(() => parseParking({}, centre)).toThrow();
    expect(overpassQuery(centre, 1000)).toContain('["amenity"="parking"](around:1000,47.04980,8.54410)');
  });
});

describe('geocode', () => {
  it('parses Nominatim results (strings → numbers, short label) and empty results', () => {
    expect(parseSearch([{ display_name: 'Baden, Bezirk Baden, Aargau, Schweiz', lat: '47.4733', lon: '8.3062' }])).toEqual({
      label: 'Baden, Bezirk Baden, Aargau',
      lat: 47.4733,
      lon: 8.3062,
    });
    expect(parseSearch([])).toBeNull();
    expect(parseSearch([{ lat: 'x', lon: 'y' }])).toBeNull();
  });
  it('station lookup swaps axes (x = lat, y = lon) and picks the first named station', () => {
    expect(nearestStationUrl(47.47, 8.31)).toContain('x=47.47&y=8.31');
    expect(parseStation({ stations: [{ name: null }, { name: 'Baden' }] })).toBe('Baden');
    expect(parseStation({ stations: [] })).toBeNull();
  });
  it('parses elevation', () => {
    expect(parseElevation({ elevation: [431] })).toBe(431);
    expect(parseElevation({})).toBeNull();
  });
});

describe('geo', () => {
  it('haversine: Zürich HB ↔ Bern ≈ 95 km', () => {
    const d = haversineM({ lat: 47.378, lon: 8.54 }, { lat: 46.9481, lon: 7.4474 });
    expect(d / 1000).toBeGreaterThan(90);
    expect(d / 1000).toBeLessThan(100);
  });
});
