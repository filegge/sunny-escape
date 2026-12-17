import { describe, expect, it } from 'vitest';
import type { SearchResult } from '../../src/lib/search';
import { loadDay, loadResult, loadUi, resultKey, saveDay, saveResult, saveUi } from '../../src/lib/session';
import { mkSpot } from '../helpers';

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}
const RESULT: SearchResult = {
  state: 'results',
  homeSun: 1,
  notices: [],
  totalSunny: 3,
  items: [{ spot: mkSpot(), sunHours: 5, trainMin: 90, carMin: 60, travelMin: 60, mode: 'car', score: 3.5, stop: 'Halt', conns: null }],
};

describe('session state', () => {
  it('day round-trips; garbage is ignored', () => {
    const s = mem();
    expect(loadDay(s)).toBeNull();
    saveDay('2026-12-18', s);
    expect(loadDay(s)).toBe('2026-12-18');
    s.setItem('sunny-escape:s1:day', '"tomorrow"');
    expect(loadDay(s)).toBeNull();
  });

  it('results are stored per start+day and come back intact', () => {
    const s = mem();
    const k1 = resultKey(47.3779, 8.5403, '2026-12-18');
    const k2 = resultKey(47.3779, 8.5403, '2026-12-19');
    const k3 = resultKey(47.4733, 8.3062, '2026-12-18');
    expect(new Set([k1, k2, k3]).size).toBe(3);
    saveResult(k1, RESULT, 1234, s);
    expect(loadResult(k1, s)).toEqual({ at: 1234, result: RESULT });
    expect(loadResult(k2, s)).toBeNull();
    expect(loadResult(k3, s)).toBeNull();
  });

  it('stay-home and none results are cached too', () => {
    const s = mem();
    saveResult('a', { state: 'stay-home', homeSun: 3.2 }, 1, s);
    saveResult('b', { state: 'none', homeSun: 1, notices: ['x'] }, 1, s);
    expect(loadResult('a', s)?.result.state).toBe('stay-home');
    expect(loadResult('b', s)?.result.state).toBe('none');
  });

  it('corrupt or foreign-shaped entries are ignored', () => {
    const s = mem();
    for (const raw of ['not json', '{}', '{"at":1}', '{"at":1,"result":{"state":"results","homeSun":1,"notices":[],"items":[{"spot":{}}]}}', '{"at":"x","result":{"state":"stay-home","homeSun":1}}', '{"at":1,"result":{"state":"weird","homeSun":1}}']) {
      s.setItem('sunny-escape:s1:k', raw);
      expect(loadResult('k', s), raw).toBeNull();
    }
  });

  it('UI state only applies to the search it was saved for', () => {
    const s = mem();
    saveUi({ key: 'k1', open: ['a', 'b'], selected: 'a', scrollY: 420 }, s);
    expect(loadUi('k1', s)).toEqual({ key: 'k1', open: ['a', 'b'], selected: 'a', scrollY: 420 });
    expect(loadUi('k2', s)).toBeNull();
    s.setItem('sunny-escape:s1:ui', '{"key":"k1","open":[1],"selected":null,"scrollY":0}');
    expect(loadUi('k1', s)).toBeNull();
  });

  it('survives storage that throws or is missing', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadDay(broken)).toBeNull();
    expect(() => saveDay('2026-12-18', broken)).not.toThrow();
    expect(() => saveResult('k', RESULT, 1, broken)).not.toThrow();
    expect(loadResult('k', broken)).toBeNull();
    expect(() => saveUi({ key: 'k', open: [], selected: null, scrollY: 0 }, broken)).not.toThrow();
  });
});
