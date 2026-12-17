import { describe, expect, it } from 'vitest';
import { approach, decodeRow, decodeSpots, encodeSpot, spotId, walkMinutes } from '../../src/lib/spots';
import { mkSpot } from '../helpers';

describe('spots file format', () => {
  it('round-trips a spot', () => {
    const s = mkSpot({ type: 'inn', name: 'Gasthaus', near: 'Dorf', park: { name: null, fee: 'paid' } });
    expect(decodeRow(encodeSpot(s))).toEqual({ ...s, park: { ...s.park, name: null } });
  });
  it('ids come from the coordinates and are stable', () => {
    expect(spotId(47.3408, 9.3334)).toBe('s473408_93334');
    expect(mkSpot({ lat: 47.3408, lon: 9.3334 }).id).toBe('s473408_93334');
  });
  it('skips malformed rows instead of failing the file', () => {
    const good = encodeSpot(mkSpot());
    const bad: unknown[] = [[], [9, 'x', 47, 8, 1, '', '', 47, 8, 1, 0], [0, '', 47, 8, 1, '', '', 47, 8, 1, 0], [0, 'x', 'a', 8, 1, '', '', 47, 8, 1, 0], [0, 'x', 147, 8, 1, '', '', 47, 8, 1, 0], 'nope', null];
    expect(decodeSpots({ v: 1, generated: 'x', spots: [good, ...bad] })).toHaveLength(1);
  });
  it('rejects a file without spots', () => {
    expect(() => decodeSpots({})).toThrow();
    expect(() => decodeSpots(null)).toThrow();
  });
});

describe('walking estimate', () => {
  it('15 min per km plus 1 min per 10 m climbed; downhill adds nothing', () => {
    expect(walkMinutes(1000, 0)).toBe(15);
    expect(walkMinutes(2000, 200)).toBe(50);
    expect(walkMinutes(1000, -300)).toBe(15);
  });
  it('approach() uses the spot and its car park', () => {
    const a = approach(mkSpot({ ele: 1305, park: { ele: 1100 } }));
    expect(a.climbM).toBe(205);
    expect(a.distM).toBeGreaterThan(500);
    expect(a.distM).toBeLessThan(600);
    expect(a.walkMin).toBe(Math.round((a.distM / 1000) * 15 + 20.5));
  });
});
