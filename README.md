# Sunny Escape ☀️

Grey where you are? Pick a day (today … +7, "Tomorrow" by default) and see where the sun is within 2.5 h, how to get there by train and car, and where to park. Spots are **discovered from OpenStreetMap**, not picked from a fixed list, so quiet hills and viewpoints show up next to the famous ones.

## How it decides
1. **Start point**: entered once, then remembered **in your browser only** (localStorage). Nothing is built in and nothing leaves your device except the API calls below.
2. **Spots** (`public/spots.json`, built by `npm run discover`): named peaks and hills, viewpoints, mountain inns/huts and towns in Switzerland and the border regions (Black Forest, Lake Constance, Vorarlberg, Liechtenstein, Jura, Como/Varese). A spot is only kept if a **public car park lies within 3 km**; the card shows that car park, whether it is free or paid, and the walk (distance, climb, estimated time).
3. **Forecast** (Open-Meteo `sunshine_duration`, 10:00–16:00):
   - the start, plus the highest spot of every 20 km cell within 130 km, in one request;
   - then up to 250 spots inside the cells that looked sunny, in a second request (this is how a quiet hill next to a famous one gets found).
4. Start ≥ 3 h of sun → "Stay put". Otherwise spots need ≥ 4 h.
5. Only for the sunny ones: drive times to the car park (OSRM, one request) and, for the best 15, the nearest public-transport stop to that car park and live connections from your nearest station after 08:00 (transport.opendata.ch).
6. Ranked by `sun hours − 1.5 × hours of the faster mode`, ≤ 150 min only, one result per 5 km, top 10. Cards show the next 3 trains, a route link, and on demand more car parks within 1 km.
7. From November to April, spots whose car park is above 1800 m are left out (pass roads are closed).

**Car parks nearby:** the monthly build also writes every public car park within 1.1 km of a spot's car park as small static files (`public/parking/`, one per 0.1° cell, a few KB each). "More parking nearby" reads those from the same site, so it doesn't depend on the often-overloaded Overpass servers; it only asks Overpass directly if the files are missing.

**Reloading the page keeps your state** for as long as the tab lives (sessionStorage): the chosen day, the last results for each start + day (redrawn without any API call; the *Refresh* button searches again), open parking lists, the highlighted spot and the scroll position.

All tunables live in `src/config.ts`. Static site, no keys, no backend: every API is called from the browser.

## Develop
```bash
npm ci
npm run dev        # http://localhost:5173 (needs public/spots.json, see below)
npm test           # unit tests (Vitest)
npm run e2e        # browser tests (Playwright), all APIs mocked, small fixture spot list
npm run discover   # builds public/spots.json from OpenStreetMap, ~10–30 min, resumable (.cache/)
npm run smoke      # LIVE check against the real APIs and the real spots.json
npm run build      # → dist/
```

## Deploy
1. Enable *Settings → Pages → Source: GitHub Actions* once.
2. Run **Actions → Refresh spot list** once. It builds `public/spots.json`, commits it and deploys. It then repeats monthly by itself, so new paths and car parks in OpenStreetMap are picked up.
3. After that every push to `main` redeploys (`pages.yml`). The deploy refuses to run while `public/spots.json` is missing, so a broken site is never published.

## Caveats
- Spot quality is only as good as OpenStreetMap: a car park that nobody mapped, or mapped as private, means the spot is missing. "Free / paid" is unknown where the mapper didn't tag it.
- Spots are paired with the **nearest** public car park within 3 km; a better one may be a bit further away. Use *More parking nearby* on a card for alternatives.
- Drive times are free-flow (OSRM has no live traffic). Walk times are an estimate (15 min/km + 1 min per 10 m up), not a trail route.
- Mountain railways and lifts often have seasonal or maintenance closures that the timetable API doesn't reflect. Check before you go.
