/** The user's start point, remembered in this browser only. */
export interface Start {
  label: string;
  lat: number;
  lon: number;
  elev?: number;
  /** nearest station name for the SBB API; null when none was found */
  station: string | null;
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Accepts only a well-formed Start; anything else (old format, garbage, tampering) → null. */
export function parseStart(raw: string | null): Start | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (typeof o.label !== 'string' || !o.label || !num(o.lat) || !num(o.lon)) return null;
    if (Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) return null;
    if (o.station !== null && typeof o.station !== 'string') return null;
    return {
      label: o.label.slice(0, 120),
      lat: o.lat,
      lon: o.lon,
      ...(num(o.elev) ? { elev: o.elev } : {}),
      station: (o.station as string | null) ?? null,
    };
  } catch {
    return null;
  }
}

export function loadStart(key: string, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Start | null {
  try {
    return parseStart(storage?.getItem(key) ?? null);
  } catch {
    return null; // storage disabled
  }
}

export function saveStart(key: string, s: Start, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(key, JSON.stringify(s));
  } catch {
    /* storage disabled or full: the app still works, it just won't remember */
  }
}
