import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTiles, cellOf, cellsAround, decodeTile, encodeLot, kindCode, type TileLot } from '../../src/lib/parkingTiles';
import { parkingFromTiles, resetParkingIndex } from '../../src/lib/parking';

const lot = (over: Partial<TileLot> = {}): TileLot => ({ lat: 47.34723, lon: 9.3272, name: 'P Hundwil', fee: 'no', capacity: 40, kind: 1, ...over });

describe('parking tiles', () => {
  it('encodes and decodes a lot without losing anything (1 m precision)', () => {
    const [cell, row] = encodeLot(lot());
    expect(cell).toBe('473_93');
    const [back] = decodeTile(cell, [row]);
    expect(back).toEqual(lot());
  });

  it('keeps unknown values unknown', () => {
    const [cell, row] = encodeLot(lot({ name: null, fee: 'unknown', capacity: null, kind: 0 }));
    expect(decodeTile(cell, [row])[0]).toMatchObject({ name: null, fee: 'unknown', capacity: null, kind: 0 });
  });

  it('puts points on either side of a cell edge into different cells, and each decodes to its own position', () => {
    const a = lot({ lat: 47.29999, lon: 8.5 });
    const b = lot({ lat: 47.30001, lon: 8.5 });
    const [ca, ra] = encodeLot(a);
    const [cb, rb] = encodeLot(b);
    expect(ca).toBe('472_85');
    expect(cb).toBe('473_85');
    expect(decodeTile(ca, [ra])[0]!.lat).toBeCloseTo(47.29999, 5);
    expect(decodeTile(cb, [rb])[0]!.lat).toBeCloseTo(47.30001, 5);
    expect(cellOf(47.3, 8.5)).toBe('473_85');
  });

  it('truncates very long names', () => {
    const [, row] = encodeLot(lot({ name: 'x'.repeat(200) }));
    expect(row[5]).toHaveLength(40);
  });

  it('cellsAround covers every cell within the radius, and only those', () => {
    expect(cellsAround({ lat: 47.35, lon: 8.55 }, 1000)).toEqual(['473_85']);
    // 0.0005° from the lat edge and the lon edge → all four neighbours
    expect(cellsAround({ lat: 47.3005, lon: 8.5005 }, 1000).sort()).toEqual(['472_84', '472_85', '473_84', '473_85']);
  });

  it('buildTiles groups by cell and lists the cells sorted', () => {
    const { index, tiles } = buildTiles([lot(), lot({ lat: 46.5, lon: 8.1 }), lot({ lat: 47.34, lon: 9.32 })]);
    expect(index).toEqual({ v: 1, cells: ['465_81', '473_93'] });
    expect(tiles.get('473_93')).toHaveLength(2);
  });

  it('kindCode maps OSM parking=* values and defaults to a plain car park', () => {
    expect([kindCode('surface'), kindCode('multi-storey'), kindCode('underground'), kindCode('street_side'), kindCode('lane'), kindCode('rooftop'), kindCode(undefined), kindCode('weird')]).toEqual([1, 2, 3, 4, 4, 5, 0, 0]);
  });

  it('rejects garbage instead of showing nonsense', () => {
    expect(() => decodeTile('nope', [])).toThrow();
    expect(() => decodeTile('473_93', 'x')).toThrow();
    expect(decodeTile('473_93', [[1, 2], 'junk', [1, 2, 'a', 0, 0, ''], [5, 5, 1, 10, 99, 'ok']])).toEqual([expect.objectContaining({ name: 'ok', kind: 0, fee: 'no', capacity: 10 })]);
  });
});

describe('parkingFromTiles', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetParkingIndex();
  });

  const serve = (files: Record<string, unknown>) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const name = /parking\/(.+)\.json/.exec(String(url))?.[1] ?? '';
        return name in files ? new Response(JSON.stringify(files[name])) : new Response('nope', { status: 404 });
      }),
    );

  it('returns the lots within the radius, nearest first, reading only the cells that exist', async () => {
    const { index, tiles } = buildTiles([lot({ name: 'near', lat: 47.3475, lon: 9.327 }), lot({ name: 'mid', lat: 47.353, lon: 9.327 }), lot({ name: 'far', lat: 47.37, lon: 9.327 })]);
    const files: Record<string, unknown> = { index };
    for (const [c, rows] of tiles) files[c] = rows;
    serve(files);
    const lots = await parkingFromTiles({ lat: 47.34723, lon: 9.3272 }, 1000, 5);
    expect(lots.map((l) => l.name)).toEqual(['near', 'mid']); // 'far' is 2.5 km away
    expect(lots[0]).toMatchObject({ fee: 'no', capacity: 40, type: 'Surface lot' });
    expect(lots[0]!.distanceM).toBeLessThan(lots[1]!.distanceM);
  });

  it('an area with no car parks gives an empty list, not an error', async () => {
    serve({ index: { v: 1, cells: ['100_100'] } });
    expect(await parkingFromTiles({ lat: 47.34723, lon: 9.3272 })).toEqual([]);
  });

  it('missing index → rejects, so the caller can fall back to Overpass', async () => {
    serve({});
    await expect(parkingFromTiles({ lat: 47.34723, lon: 9.3272 })).rejects.toThrow();
  });
});
