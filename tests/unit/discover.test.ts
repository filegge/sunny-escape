import { describe, expect, it } from 'vitest';
import { classify, finalize, GridIndex, mergeNear, missingElevations, pairWithParking, parkingQuery, parseEle, promoteInns, spotsQuery, splitTile, tiles, BBOX, type OsmElement, type RawSpot } from '../../src/lib/discover';
import { haversineM } from '../../src/lib/geo';

const node = (id: number, lat: number, lon: number, tags: Record<string, string>): OsmElement => ({ type: 'node', id, lat, lon, tags });

// Hundwiler Höhi at its OSM position; the car park and village are SYNTHETIC (≈1.7 km away) for the pairing tests.
const HOEHI = node(1, 47.3408, 9.3334, { natural: 'peak', name: 'Hundwiler Höhi', ele: '1305' });

describe('parseEle', () => {
  it.each([
    ['1305', 1305],
    ['1305.5', 1305.5],
    ['1305 m', 1305],
    [' 880m ', 880],
  ])('%s → %s', (s, n) => expect(parseEle(s)).toBe(n));
  it.each(['', undefined, 'abc', '1,305', '12000', '~900', '900-1000'])('%s → null', (s) => expect(parseEle(s)).toBeNull());
});

describe('classify', () => {
  const els: OsmElement[] = [
    HOEHI,
    node(2, 47.1, 9.0, { natural: 'peak' }), // unnamed peak: skipped
    node(3, 47.2, 9.1, { tourism: 'viewpoint' }), // unnamed viewpoint: kept
    node(4, 47.2, 9.2, { tourism: 'viewpoint', name: 'Aussichtspunkt X', ele: '700' }),
    node(5, 47.3, 9.3, { tourism: 'alpine_hut', name: 'Hütte' }),
    node(6, 47.4, 9.4, { amenity: 'restaurant', name: 'Berggasthaus' }),
    node(7, 47.5, 9.5, { amenity: 'restaurant' }), // unnamed restaurant: skipped
    node(8, 47.6, 9.6, { place: 'town', name: 'Städtli' }),
    node(9, 47.7, 9.7, { place: 'village', name: 'Dorf' }),
    node(10, 47.8, 9.8, { place: 'city', name: 'Stadt' }),
    node(11, 47.0, 9.0, { amenity: 'parking', name: 'P1', fee: 'yes', capacity: '30' }),
    node(12, 47.0, 9.1, { amenity: 'parking', access: 'private' }),
    node(13, 47.0, 9.2, { amenity: 'parking', access: 'customers' }),
    node(14, 47.0, 9.3, { amenity: 'parking', fee: 'no', ele: '1100' }),
    { type: 'way', id: 15, center: { lat: 47.0, lon: 9.4 }, tags: { amenity: 'parking' } },
    { type: 'relation', id: 16, tags: { natural: 'peak', name: 'No geometry' } },
  ];
  const c = classify(els);

  it('spots: named peaks, any viewpoint, huts, towns and cities (not villages)', () => {
    expect(c.spots.map((s) => `${s.type}:${s.name}`).sort()).toEqual(['inn:Hütte', 'peak:Hundwiler Höhi', 'town:Stadt', 'town:Städtli', 'viewpoint:', 'viewpoint:Aussichtspunkt X']);
    expect(c.spots.find((s) => s.name === 'Hundwiler Höhi')?.ele).toBe(1305);
  });
  it('restaurants are only candidates', () => {
    expect(c.eateries.map((e) => e.name)).toEqual(['Berggasthaus']);
  });
  it('places include villages and towns', () => {
    expect(c.places.map((p) => p.name).sort()).toEqual(['Dorf', 'Stadt', 'Städtli']);
  });
  it('only public car parks, with fee, name and way centres', () => {
    expect(c.lots.map((l) => [l.name, l.fee, l.ele])).toEqual([
      ['P1', 'paid', null],
      [null, 'free', 1100],
      [null, 'unknown', null],
    ]);
  });
});

describe('GridIndex', () => {
  const a = { lat: 47.0, lon: 8.0 };
  const near = { lat: 47.0, lon: 8.03 }; // ≈ 2.3 km east
  const far = { lat: 47.0, lon: 8.1 };
  const g = new GridIndex();
  [near, far].forEach((p) => g.add(p));
  it('finds only what is within the radius, across cell borders', () => {
    expect(g.near(a, 3000).map((x) => x.item)).toEqual([near]);
    expect(g.near(a, 1000)).toEqual([]);
    expect(g.nearest(a, 20000)?.item).toBe(near);
  });
  it('agrees with brute force', () => {
    const pts = Array.from({ length: 200 }, (_, i) => ({ lat: 47 + ((i * 37) % 100) / 1000, lon: 8 + ((i * 53) % 100) / 1000 }));
    const idx = new GridIndex();
    pts.forEach((p) => idx.add(p));
    const q = { lat: 47.05, lon: 8.05 };
    const brute = pts.filter((p) => haversineM(q, p) <= 2500).length;
    expect(idx.near(q, 2500)).toHaveLength(brute);
  });
});

describe('promoteInns / mergeNear', () => {
  const peak: RawSpot = { type: 'peak', name: 'Gipfel', lat: 47.0, lon: 8.0, ele: 1500 };
  it('an eatery becomes an inn only within 300 m of a peak or viewpoint', () => {
    const close: RawSpot = { type: 'inn', name: 'Gasthaus oben', lat: 47.001, lon: 8.0, ele: null }; // ≈ 111 m
    const farAway: RawSpot = { type: 'inn', name: 'Gasthaus im Dorf', lat: 47.01, lon: 8.0, ele: null };
    expect(promoteInns([close, farAway], [peak]).map((e) => e.name)).toEqual(['Gasthaus oben']);
    expect(promoteInns([close], [{ ...peak, type: 'town' }])).toEqual([]);
  });
  it('merges within 300 m: peak > viewpoint > inn > town; the survivor adopts a missing name and elevation', () => {
    const view: RawSpot = { type: 'viewpoint', name: '', lat: 47.0005, lon: 8.0, ele: null };
    const inn: RawSpot = { type: 'inn', name: 'Gasthaus', lat: 47.001, lon: 8.0, ele: 1490 };
    const out = mergeNear([inn, view]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: 'viewpoint', name: 'Gasthaus', ele: 1490 });
    expect(mergeNear([inn, peak, view])).toHaveLength(1);
    expect(mergeNear([inn, peak, view])[0]?.type).toBe('peak');
  });
  it('spots further apart than 300 m all stay', () => {
    const b: RawSpot = { ...peak, name: 'B', lat: 47.01 };
    expect(mergeNear([peak, b])).toHaveLength(2);
  });
});

describe('pairWithParking / finalize', () => {
  const places = [{ name: 'Hundwil', lat: 47.3560, lon: 9.3100 }];
  const spot = (o: Partial<RawSpot> = {}): RawSpot => ({ type: 'peak', name: 'Hundwiler Höhi', lat: 47.3408, lon: 9.3334, ele: 1305, ...o });
  const lot = (lat: number, lon: number, o = {}) => ({ lat, lon, name: null, fee: 'unknown' as const, ele: null, ...o });

  it('pairs the NEAREST public car park within 3 km and drops spots without one', () => {
    const lots = [lot(47.338, 9.311, { name: 'far-ish' }), lot(47.34, 9.3283, { name: 'closest' })];
    const { pending, noParking } = pairWithParking([spot(), spot({ name: 'Remote', lat: 46.0, lon: 7.0 })], lots, places);
    expect(noParking).toBe(1);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.lot.name).toBe('closest');
    expect(pending[0]?.near).toBe('Hundwil');
  });
  it('a car park 3.2 km away does not count', () => {
    const { pending } = pairWithParking([spot()], [lot(47.3408, 9.3334 + 0.0425)], places); // ≈ 3.2 km
    expect(pending).toEqual([]);
  });
  it('towns get no "near" label', () => {
    const { pending } = pairWithParking([spot({ type: 'town', name: 'Stadt' })], [lot(47.3408, 9.3334)], places);
    expect(pending[0]?.near).toBe('');
  });

  it('lists exactly the points whose elevation is missing (deduplicated)', () => {
    const lots = [lot(47.338, 9.311, { ele: 1100 }), lot(47.34, 9.3283)];
    const { pending } = pairWithParking([spot({ ele: null }), spot({ ele: null, name: 'Twin', lat: 47.3412 })], lots, places);
    const missing = missingElevations(pending);
    expect(missing.length).toBeGreaterThanOrEqual(2);
    expect(new Set(missing.map((p) => `${p.lat},${p.lon}`)).size).toBe(missing.length);
  });

  it('finalize: fills elevations, labels unnamed viewpoints, drops unknown or > 2200 m, sorts, de-duplicates', () => {
    const lots = [lot(47.3408, 9.3334, { ele: 1200 })];
    const { pending } = pairWithParking(
      [spot({ ele: null }), spot({ type: 'viewpoint', name: '', lat: 47.3409, lon: 9.3335, ele: 900 }), spot({ name: 'Too high', ele: 2500, lat: 47.3411 }), spot({ name: 'No ele anywhere', ele: null, lat: 47.3500, lon: 9.3500 })],
      lots,
      places,
    );
    const fetched = new Map([['47.3408,9.3334', 1301]]);
    const out = finalize(pending, fetched);
    expect(out.droppedTooHigh).toBe(1);
    expect(out.droppedNoEle).toBe(1);
    expect(out.spots.map((s) => [s.name, s.ele])).toEqual([
      ['Hundwiler Höhi', 1301],
      ['Viewpoint above Hundwil', 900],
    ]);
    expect(out.spots[0]?.park.ele).toBe(1200);
    expect(out.spots[0]?.id).toBe('s473408_93334');
  });
});

describe('Overpass queries and tiling', () => {
  it('25 tiles cover the whole box without gaps', () => {
    const t = tiles();
    expect(t).toHaveLength(25);
    expect(Math.min(...t.map((x) => x.south))).toBe(BBOX.south);
    expect(Math.max(...t.map((x) => x.north))).toBe(BBOX.north);
    expect(Math.max(...t.map((x) => x.east))).toBe(BBOX.east);
    const area = t.reduce((a, x) => a + (x.north - x.south) * (x.east - x.west), 0);
    expect(area).toBeCloseTo((BBOX.north - BBOX.south) * (BBOX.east - BBOX.west), 6);
  });
  it('splitTile gives four quarters that tile the original', () => {
    const q = splitTile({ south: 46, west: 8, north: 46.5, east: 9 });
    expect(q).toHaveLength(4);
    expect(q.reduce((a, x) => a + (x.north - x.south) * (x.east - x.west), 0)).toBeCloseTo(0.5, 9);
  });
  it('queries ask for the right things and exclude private parking', () => {
    const t = { south: 47, west: 9, north: 47.5, east: 10 };
    const sq = spotsQuery(t);
    for (const needle of ['"natural"="peak"', '"tourism"="viewpoint"', '"tourism"="alpine_hut"', 'town|city|village', 'restaurant|cafe', 'around.anchors:300', '(47,9,47.5,10)', 'out center tags']) expect(sq).toContain(needle);
    const pq = parkingQuery(t);
    expect(pq).toContain('"amenity"="parking"');
    expect(pq).toContain('private|no|customers|permit|delivery');
  });
});
