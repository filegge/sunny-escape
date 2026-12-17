/** Single place for every tunable. Tests import this too, so changing a value here moves the tests with it. */
export const CONFIG = {
  /** localStorage key for the last start point the user entered (there is no built-in default). */
  startStorageKey: 'sunny-escape:start:v1',

  /** Sun window: local hours [start, end]. Sums hourly values stamped start+1 … end (Open-Meteo stamps the END of each hour). */
  windowStartHour: 10,
  windowEndHour: 16,
  /** Start point at/above this many sun hours → "stay home". */
  homeSunnyHours: 3,
  /** Destination must reach this many sun hours to qualify. */
  destSunnyHours: 4,

  maxTravelMin: 150,
  /** score = sunHours − penaltyPerHour × travelHours */
  penaltyPerHour: 1.5,
  maxResults: 10,
  /** Only sunny spots get travel lookups (sunniest first, at most `maxPerCell` per 20 km cell). */
  maxTravelLookups: 60,
  maxPerCell: 3,
  /** Live train lookups for the best of those (each = one station lookup + one connections request). */
  trainLookups: 15,
  /** Straight-line radius around the start that spots are considered in (≈ 150 min by road). */
  searchRadiusKm: 130,
  /** Stage 1 (one point per 20 km cell): a cell is worth a closer look from this many sun hours. */
  coarseSunnyHours: 3,
  /** Stage 2 budget: spots forecast individually. */
  fineSpots: 250,
  /** Of results closer together than this, only the best is shown. */
  dedupeKm: 5,
  /** Nov–Apr: car parks above this are treated as snowed in. */
  winterMaxParkEle: 1800,

  maxDaysAhead: 7,
  trainDepartureTime: '08:00',
  trainsPerDest: 3,
  trainConcurrency: 3,

  parkingRadiusM: 1000,
  maxParking: 5,

  requestTimeoutMs: 15000,
} as const;

export type Config = typeof CONFIG;
