import { spotId, type Spot } from '../src/lib/spots';

/** A synthetic spot with a car park 550 m south and 100 m below it. */
export function mkSpot(o: Partial<Omit<Spot, 'id' | 'park'>> & { park?: Partial<Spot['park']> } = {}): Spot {
  const lat = o.lat ?? 47.3;
  const lon = o.lon ?? 8.8;
  const ele = o.ele ?? 1000;
  return {
    id: spotId(lat, lon),
    type: o.type ?? 'peak',
    name: o.name ?? `Peak ${lat.toFixed(3)},${lon.toFixed(3)}`,
    near: o.near ?? 'Dorf',
    lat,
    lon,
    ele,
    park: { name: 'Lot', lat: lat - 0.005, lon, ele: ele - 100, fee: 'free', ...o.park },
  };
}
