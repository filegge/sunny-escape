# Sunny Escape 🌤️

Grey where you are? Go chase the sun.

Pick a day (today to +7). The app finds spots with 4+ hours of sun (10:00–16:00) within 2.5 h by train or car. Best sun for the least driving comes first.

- **No fixed list.** Peaks, viewpoints, inns and towns come from OpenStreetMap, so quiet hills show up next to the famous ones.
- **Every spot has a public car park** within 3 km. Free or paid is shown when OSM knows.
- **Your start point stays in your browser.** Nothing else about you leaves it.

## Run it

```bash
npm ci
npm run discover   # builds the spot list from OSM, about an hour
npm run dev
```

## Ship it

Settings → Pages → Source: GitHub Actions. Then run **Actions → Refresh spot list** once. It builds the data and deploys. It repeats monthly by itself.

## Check it

```bash
npm test       # unit
npm run e2e    # browser, APIs mocked
```

Tweak the rules in `src/config.ts`.

## Good to know

- The forecast is a model. It does not see valley fog.
- Walk times are one way, straight line. Real trails are longer.
- A spot is missing if OSM has no public car park near it.
- Trains and lifts run on their own schedule. Check before you go.

Data © OpenStreetMap contributors (ODbL). Forecast by Open-Meteo.
