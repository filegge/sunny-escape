import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Destination } from '../../src/data/destinations';
import { decide, score, type Candidate } from '../../src/lib/rank';

const dest = (id: string): Destination => ({
  id,
  name: id,
  country: 'CH',
  region: 'x',
  tags: [],
  sunPoint: { lat: 47, lon: 8, elev: 500 },
  carPoint: { lat: 47, lon: 8 },
  station: id,
});
const cand = (id: string, sunHours: number | null, trainMin: number | null, carMin: number | null): Candidate => ({
  dest: dest(id),
  sunHours,
  trainMin,
  carMin,
});

describe('decide', () => {
  const sunny = [cand('A', 6, 60, 60)];

  it('home at exactly 3.0 h → stay home; 2.9 h → search', () => {
    expect(decide(3.0, sunny).state).toBe('stay-home');
    expect(decide(2.9, sunny).state).toBe('results');
  });

  it('destination needs ≥ 4 h (boundary inclusive)', () => {
    expect(decide(0, [cand('A', 4.0, 60, 60)]).state).toBe('results');
    expect(decide(0, [cand('A', 3.99, 60, 60)]).state).toBe('none');
  });

  it('travel cut-off is 150 min inclusive, using the fastest mode', () => {
    expect(decide(0, [cand('A', 6, 150, null)]).state).toBe('results');
    expect(decide(0, [cand('A', 6, 151, null)]).state).toBe('none');
    // slow train but quick car still qualifies, and is labelled car
    const d = decide(0, [cand('A', 6, 200, 90)]);
    expect(d.state === 'results' && d.items[0]).toMatchObject({ mode: 'car', travelMin: 90 });
  });

  it('6 h of sun at 40 min beats 7 h at 2.5 h', () => {
    const d = decide(0, [cand('far', 7, 150, null), cand('near', 6, 40, null)]);
    expect(d.state === 'results' && d.items.map((i) => i.dest.id)).toEqual(['near', 'far']);
  });

  it('score = sun − 1.5 × travel hours', () => {
    expect(score(6, 40, CONFIG.penaltyPerHour)).toBeCloseTo(5, 10);
    expect(score(7, 150, CONFIG.penaltyPerHour)).toBeCloseTo(3.25, 10);
  });

  it('ties on score go to the shorter trip, then name', () => {
    const d = decide(0, [cand('B', 5, 60, null), cand('A', 5, 60, null)]);
    expect(d.state === 'results' && d.items.map((i) => i.dest.id)).toEqual(['A', 'B']);
  });

  it('train is preferred when train and car tie', () => {
    const d = decide(0, [cand('A', 5, 60, 60)]);
    expect(d.state === 'results' && d.items[0]?.mode).toBe('train');
  });

  it('OSRM unavailable (carMin null everywhere) → ranks on train times alone', () => {
    const d = decide(0, [cand('A', 5, 60, null), cand('B', 5, null, null)]);
    expect(d.state === 'results' && d.items.map((i) => i.dest.id)).toEqual(['A']);
  });

  it('no train times (e.g. no station nearby) → ranks on car alone', () => {
    const d = decide(0, [cand('A', 5, null, 80), cand('B', 5, null, null)]);
    expect(d.state === 'results' && d.items).toHaveLength(1);
    expect(d.state === 'results' && d.items[0]?.mode).toBe('car');
  });

  it('skips destinations without a forecast', () => {
    expect(decide(0, [cand('A', null, 60, 60)]).state).toBe('none');
  });

  it('"none" when nothing is sunny enough', () => {
    expect(decide(1, [cand('A', 2, 30, 30), cand('B', 3.5, 30, 30)])).toEqual({ state: 'none', homeSun: 1 });
  });
});
