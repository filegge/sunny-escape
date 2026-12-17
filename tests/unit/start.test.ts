import { describe, expect, it } from 'vitest';
import { loadStart, parseStart, saveStart, type Start } from '../../src/lib/start';

const S: Start = { label: 'Baden, Aargau', lat: 47.4733, lon: 8.3062, elev: 385, station: 'Baden' };

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe('start point storage', () => {
  it('round-trips through storage', () => {
    const st = memStorage();
    saveStart('k', S, st);
    expect(loadStart('k', st)).toEqual(S);
  });
  it('nothing stored → null (first visit: no hidden default)', () => {
    expect(loadStart('k', memStorage())).toBeNull();
  });
  it('rejects garbage, old shapes and out-of-range coordinates', () => {
    for (const raw of ['not json', '{}', '[]', 'null', '{"label":"x","lat":"47","lon":8,"station":null}', '{"label":"","lat":47,"lon":8,"station":null}', '{"label":"x","lat":147,"lon":8,"station":null}', '{"label":"x","lat":47,"lon":8,"station":5}']) {
      expect(parseStart(raw), raw).toBeNull();
    }
  });
  it('keeps a start without station or elevation', () => {
    expect(parseStart('{"label":"Somewhere","lat":47,"lon":8,"station":null}')).toEqual({ label: 'Somewhere', lat: 47, lon: 8, station: null });
  });
  it('survives storage that throws (private mode, disabled storage)', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadStart('k', broken)).toBeNull();
    expect(() => saveStart('k', S, broken)).not.toThrow();
  });
});
