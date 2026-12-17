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
  /** Only sunny destinations get travel lookups; cap them (sunniest first) to protect the free APIs. */
  maxTravelLookups: 25,

  maxDaysAhead: 7,
  trainDepartureTime: '08:00',
  trainsPerDest: 3,
  trainConcurrency: 3,

  parkingRadiusM: 1000,
  maxParking: 5,

  requestTimeoutMs: 15000,
} as const;

export type Config = typeof CONFIG;
