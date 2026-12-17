# Sunny Escape ☀️

Grey where you are? Pick a day (today … +7, "Tomorrow" by default) and see where the sun is within 2.5 h, how to get there by train and car, and where to park.

**How it decides**
1. Your start point: entered once, then remembered **in your browser only** (localStorage). Nothing is built in and nothing leaves your device except the API calls below.
2. Forecast sunshine hours 10:00–16:00 (Open-Meteo) for the start and ~46 curated destinations around the Zürich region, in one request.
3. Start ≥ 3 h of sun → "Stay put". Otherwise destinations need ≥ 4 h of sun.
4. Only for those sunny ones: live drive times (OSRM, one request) and live train connections from your nearest station after 08:00 (transport.opendata.ch).
5. Ranked by `sun hours − 1.5 × hours of the faster mode`, ≤ 150 min only; top 10 shown with the next 3 trains, a route link and, on demand, car parks within 1 km (OpenStreetMap).

All tunables live in `src/config.ts`; destinations in `src/data/destinations.ts`.

Static site, no keys, no backend: every API is called from the browser.

## Develop
```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run e2e        # browser tests (Playwright), all APIs mocked
npm run smoke      # LIVE API check, needs internet: station names, routing, forecast shapes
npm run build      # → dist/
```

## Deploy
Push to `main`; `.github/workflows/pages.yml` publishes to GitHub Pages (enable *Settings → Pages → Source: GitHub Actions* once).

## Caveats
- Drive times are free-flow (OSRM has no live traffic).
- Destination coordinates were entered by hand. Run `npm run smoke` once and fix anything it flags.
- Mountain railways and lifts often have seasonal or maintenance closures that the timetable API doesn't reflect. Check before you go.
