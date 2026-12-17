import { describe, expect, it } from 'vitest';
import { haversineM } from '../../src/lib/geo';
import { cellKey } from '../../src/lib/select';
import { ALL_SPOTS, SPOTS } from '../dataset';

describe('browser-test dataset sanity (the E2E scenarios rely on this geometry)', () => {
  it('unique ids and names', () => {
    expect(new Set(ALL_SPOTS.map((s) => s.id)).size).toBe(ALL_SPOTS.length);
    expect(new Set(ALL_SPOTS.map((s) => s.name)).size).toBe(ALL_SPOTS.length);
  });
  it('every spot is in its own cell, except Bravo and Hidden Hill who share one', () => {
    const cells = new Map<string, string[]>();
    for (const [k, s] of Object.entries(SPOTS)) cells.set(cellKey(s), [...(cells.get(cellKey(s)) ?? []), k]);
    expect([...cells.values()].filter((v) => v.length > 1)).toEqual([['bravo', 'hidden']]);
  });
  it('the shared cell: Bravo is the higher one (the coarse representative), 5+ km from Hidden Hill', () => {
    expect(SPOTS.bravo!.ele).toBeGreaterThan(SPOTS.hidden!.ele);
    expect(haversineM(SPOTS.bravo!, SPOTS.hidden!)).toBeGreaterThan(5000);
  });
  it('nothing else is within 5 km of another spot (so the result dedupe never interferes)', () => {
    for (const a of ALL_SPOTS) for (const b of ALL_SPOTS) if (a !== b) expect(haversineM(a, b), `${a.name}/${b.name}`).toBeGreaterThan(5000);
  });
});
