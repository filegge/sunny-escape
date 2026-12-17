import { describe, expect, it } from 'vitest';
import { cellKey, dedupeByDistance, fineSelection, groupCells, pickSunny, winterBlocked, withinKm } from '../../src/lib/select';
import { mkSpot } from '../helpers';

const ZH = { lat: 47.3779, lon: 8.5403 };

describe('withinKm', () => {
  it('keeps spots inside the radius only', () => {
    const near = mkSpot({ lat: 47.3, lon: 8.8 }); // ≈ 24 km
    const far = mkSpot({ lat: 46.0, lon: 8.9 }); // ≈ 150 km
    expect(withinKm([near, far], ZH, 130)).toEqual([near]);
  });
});

describe('winterBlocked', () => {
  const high = mkSpot({ park: { ele: 1900 } });
  const low = mkSpot({ park: { ele: 1700 } });
  it('Nov–Apr: car parks above 1800 m are out; low ones stay', () => {
    for (const d of ['2026-11-01', '2026-12-17', '2027-01-15', '2027-04-30']) {
      expect(winterBlocked(high, d), d).toBe(true);
      expect(winterBlocked(low, d), d).toBe(false);
    }
  });
  it('May–Oct: nothing is blocked', () => {
    for (const d of ['2026-05-01', '2026-07-15', '2026-10-31']) expect(winterBlocked(high, d), d).toBe(false);
  });
  it('the 1800 m limit itself is allowed', () => {
    expect(winterBlocked(mkSpot({ park: { ele: 1800 } }), '2026-12-17')).toBe(false);
  });
});

describe('groupCells', () => {
  it('the representative of a cell is its highest spot; far spots form other cells', () => {
    const a = mkSpot({ lat: 47.3, lon: 8.8, ele: 800 });
    const b = mkSpot({ lat: 47.301, lon: 8.801, ele: 1400 });
    const c = mkSpot({ lat: 46.5, lon: 9.5, ele: 2000 });
    const cells = groupCells([a, b, c]);
    expect(cells).toHaveLength(2);
    expect(cells.find((x) => x.spots.includes(a))?.rep).toBe(b);
    expect(cellKey(a)).toBe(cellKey(b));
    expect(cellKey(a)).not.toBe(cellKey(c));
  });
  it('130 km radius ≈ 130 coarse points (well under the API budget)', () => {
    const grid = [];
    for (let lat = 46.2; lat <= 48.55; lat += 0.04) for (let lon = 6.8; lon <= 10.4; lon += 0.06) grid.push(mkSpot({ lat, lon }));
    const cells = groupCells(withinKm(grid, ZH, 130));
    expect(cells.length).toBeGreaterThan(80);
    expect(cells.length).toBeLessThan(200);
  });
});

describe('fineSelection', () => {
  const many = (n: number, lat: number, lon: number) => Array.from({ length: n }, (_, i) => mkSpot({ lat: lat + i * 0.0003, lon: lon + i * 0.0002, ele: 500 + i, type: (['peak', 'viewpoint', 'inn', 'town'] as const)[i % 4] }));

  it('never exceeds the total budget', () => {
    const cells = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => groupCells(many(120, 46.3 + k * 0.4, 8.0 + k * 0.4))).flat();
    expect(fineSelection(cells, 250).length).toBeLessThanOrEqual(250);
  });
  it('spreads over cells: every sunny cell is represented', () => {
    const cells = [0, 1, 2].flatMap((k) => groupCells(many(100, 46.3 + k * 0.6, 8 + k * 0.6)));
    const picked = fineSelection(cells, 250);
    for (const c of cells) expect(picked.some((s) => c.spots.includes(s))).toBe(true);
  });
  it('spreads over types inside a cell: a small allowance still contains all four', () => {
    const [cell] = groupCells(many(80, 47.0, 8.5));
    const picked = fineSelection([cell!], 8);
    expect(new Set(picked.map((s) => s.type)).size).toBe(4);
  });
  it('a lone cell is capped per cell', () => {
    expect(fineSelection(groupCells(many(300, 47.0, 8.5)), 250, 40).length).toBeLessThanOrEqual(40 * 2); // 300 spots span at most a couple of cells
  });
  it('empty in → empty out', () => {
    expect(fineSelection([])).toEqual([]);
  });
});

describe('pickSunny / dedupeByDistance', () => {
  const at = (sun: number, lat: number, lon: number, ele = 1000) => ({ spot: mkSpot({ lat, lon, ele }), sun });
  it('≥ threshold only, sunniest first, 3 per cell, capped overall', () => {
    const list = [at(3.9, 47.3, 8.8), at(6, 47.3, 8.8001), at(5, 47.3, 8.8002), at(5.5, 47.3, 8.8003), at(4.5, 47.3, 8.8004), at(4, 46.5, 9.5)];
    const out = pickSunny(list, 4, 3, 60);
    expect(out.map((x) => x.sun)).toEqual([6, 5.5, 5, 4]); // 3 from the first cell, the 4.0 (boundary) elsewhere
    expect(pickSunny(list, 4, 3, 2)).toHaveLength(2);
  });
  it('keeps the best of results closer than 5 km', () => {
    const best = { spot: mkSpot({ lat: 47.3, lon: 8.8 }) };
    const nearby = { spot: mkSpot({ lat: 47.31, lon: 8.8 }) }; // 1.1 km
    const other = { spot: mkSpot({ lat: 47.4, lon: 8.8 }) }; // 11 km
    expect(dedupeByDistance([best, nearby, other])).toEqual([best, other]);
  });
});
