import { expect, test, type Page } from '@playwright/test';
import { CONFIG } from '../../src/config';
import { SPOTS } from '../dataset';
import { freezeTime, GREY, GREY_CAR_ONLY_ORDER, GREY_EVERYWHERE, GREY_ORDER, GREY_SUMMER_ORDER, GREY_TRAIN_ONLY_ORDER, mockApis, seedDay, seedStart, SUNNY_HOME, TEST_START } from './mocks';

type Key = keyof typeof SPOTS;
const card = (page: Page, k: Key) => page.locator(`#card-${SPOTS[k]!.id}`);
const names = (page: Page) => page.locator('li.card h2').allTextContents();
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), CONFIG.startStorageKey);
/** wait until the page stops scrolling */
const settle = async (page: Page) => {
  let last = -1;
  for (let i = 0; i < 30; i++) {
    const y = await page.evaluate(() => Math.round(window.scrollY));
    if (y === last) return;
    last = y;
    await page.waitForTimeout(120);
  }
};
const lats = (url: string) => new URL(url).searchParams.get('latitude')!.split(',');

test.beforeEach(async ({ page }) => {
  await freezeTime(page);
});

test.describe('start point (no built-in default)', () => {
  test('first visit: asks for a start and makes no API call until one is entered', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#status .msg.setup')).toContainText('Where are you starting from?');
    await expect(page.locator('#start-label')).toHaveText('not set');
    await expect(page.locator('#start-q')).toBeVisible();
    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(page.locator('#status .msg.setup')).toBeVisible();
    await expect(page.locator('li.card')).toHaveCount(0);
    expect(calls.total()).toBe(0);
    expect(calls.spots).toHaveLength(0);
  });

  test('an entered start is remembered in this browser and used after a reload', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await page.locator('#start-q').fill('Baden');
    await page.getByRole('button', { name: 'Use' }).click();

    await expect(page.locator('#start-label')).toHaveText('Baden, Bezirk Baden, Aargau');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(lats(calls.weather[0]!)[0]).toBe('47.4733');
    expect(calls.weather[0]).toContain('elevation=385,'); // looked up for the start
    expect(calls.connections.at(-1)).toContain('from=Baden');
    expect(JSON.parse((await stored(page))!)).toMatchObject({ label: 'Baden, Bezirk Baden, Aargau', lat: 47.4733, lon: 8.3062, station: 'Baden' });

    await page.reload();
    await expect(page.locator('#start-label')).toHaveText('Baden, Bezirk Baden, Aargau');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.nominatim).toHaveLength(1);
  });

  test('changing the start replaces the remembered one and searches again', async ({ page }) => {
    await seedStart(page);
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#start-label')).toHaveText(TEST_START.label);
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(lats(calls.weather[0]!)[0]).toBe(String(TEST_START.lat));

    await page.locator('#start-details summary').click();
    await page.locator('#start-q').fill('Baden');
    await page.getByRole('button', { name: 'Use' }).click();
    await expect(page.locator('#start-label')).toHaveText('Baden, Bezirk Baden, Aargau');
    await expect.poll(() => calls.weather.length).toBe(4);
    expect(JSON.parse((await stored(page))!).label).toBe('Baden, Bezirk Baden, Aargau');
  });

  test('a corrupt stored start is ignored → like a first visit', async ({ page }) => {
    await seedStart(page, '{"label":"x","lat":"oops"}');
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#status .msg.setup')).toBeVisible();
    expect(calls.total()).toBe(0);
  });

  test('unknown address → friendly message, remembered start unchanged', async ({ page }) => {
    await seedStart(page);
    await mockApis(page, GREY);
    await page.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await page.locator('#start-details summary').click();
    await page.locator('#start-q').fill('asdfghjkl');
    await page.getByRole('button', { name: 'Use' }).click();
    await expect(page.locator('#status .msg.error')).toContainText("Couldn't find");
    await expect(page.locator('#start-label')).toHaveText(TEST_START.label);
    expect(JSON.parse((await stored(page))!).label).toBe(TEST_START.label);
  });
});

test.describe('day picker', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('opens on tomorrow, limits the picker to today…+7, Tomorrow resets the day', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    const day = page.locator('#day');
    await expect(day).toHaveValue('2026-12-18');
    await expect(day).toHaveAttribute('min', '2026-12-17');
    await expect(day).toHaveAttribute('max', '2026-12-24');
    await expect(page.locator('li.card').first()).toBeVisible();
    expect(calls.weather[0]).toContain('start_date=2026-12-18&end_date=2026-12-18');

    await day.fill('2026-12-21');
    await expect.poll(() => calls.weather.length).toBe(4);
    expect(calls.weather[2]).toContain('start_date=2026-12-21');
    await expect(page.locator('li.card').first()).toBeVisible();
    expect(calls.connections.at(-1)).toContain('date=2026-12-21');

    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(day).toHaveValue('2026-12-18');
  });

  test('+7 works; +8 and past days are refused without any API call', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('li.card').first()).toBeVisible();
    const before = calls.total();

    await page.locator('#day').fill('2026-12-25');
    await expect(page.locator('#status .msg.error')).toContainText('Pick a day between Thu 17 Dec and Thu 24 Dec');
    await expect(page.locator('li.card')).toHaveCount(0);
    await page.locator('#day').fill('2026-12-16');
    await expect(page.locator('#status .msg.error')).toBeVisible();
    expect(calls.total()).toBe(before);

    await page.locator('#day').fill('2026-12-24');
    await expect(page.locator('li.card').first()).toBeVisible();
    expect(calls.weather.at(-1)).toContain('start_date=2026-12-24');
  });
});

test.describe('results', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('grey start: spots ranked on live fastest mode, details, API budget, map, lazy parking', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');

    await expect(page.locator('li.card')).toHaveCount(5);
    expect(await names(page)).toEqual(GREY_ORDER);
    await expect(page.locator('#status .msg.ok')).toContainText('Grey here (1.0 h of sun on Fri 18 Dec)');
    await expect(page.locator('#status .msg.ok')).toContainText('5 sunny spots');

    // — Hidden Hill is only found in the closer look (its area's representative, Bravo, has 3.4 h)
    await expect(card(page, 'hidden')).toBeVisible();
    await expect(card(page, 'bravo')).toHaveCount(0); // 3.4 h
    await expect(card(page, 'foxtrot')).toHaveCount(0); // 3.9 h
    await expect(card(page, 'golf')).toHaveCount(0); // 160 min by car, 170 by train
    await expect(card(page, 'hotel')).toHaveCount(0); // car park at 1900 m in December
    await expect(card(page, 'grey')).toHaveCount(0);
    await expect(card(page, 'far')).toHaveCount(0); // beyond 130 km

    // — sun window sums only 11:00…16:00 stamps
    await expect(card(page, 'alpha').locator('.sun')).toHaveAttribute('data-sun', '5.8');
    await expect(card(page, 'charlie').locator('.sun')).toHaveAttribute('data-sun', '4.0');

    // — card content: spot, car park, climb/walk, fee, live trains
    const alpha = card(page, 'alpha');
    await expect(alpha).toContainText('Peak · near Seedorf · 1800 m');
    await expect(alpha.locator('.park-main')).toContainText('Alpha car park · Free · 88 min walk (0.6 km, +800 m)');
    await expect(card(page, 'hidden').locator('.park-main')).toContainText('Car park · Fee unknown');
    await expect(card(page, 'delta')).toContainText('Town · 600 m');
    await expect(card(page, 'charlie').locator('.park-main')).toContainText('Paid');
    await expect(alpha.locator('.chip.fastest')).toHaveAttribute('data-mode', 'car');
    await expect(alpha.locator('.chip[data-mode="train"]')).toContainText('1h 50');
    await expect(card(page, 'delta').locator('.chip.fastest')).toHaveAttribute('data-mode', 'train');
    for (const k of ['alpha', 'hidden', 'charlie', 'delta', 'echo'] as Key[]) {
      await expect(card(page, k).locator('.conns li')).toHaveCount(3);
      await expect(card(page, k).locator('a[href*="sbb.ch"]')).toHaveAttribute('href', new RegExp(`von=Z%C3%BCrich\\+Oerlikon.*datum=18\\.12\\.2026`));
    }
    await expect(alpha.locator('.trains')).toContainText('To Stop Alpha Peak');
    await expect(alpha.locator('.conns li').first()).toContainText('08:07 → 09:57');

    // — API budget: two forecast requests, one routing request, lookups only for sunny spots
    expect(calls.weather).toHaveLength(2);
    expect(lats(calls.weather[0]!)).toHaveLength(1 + 8); // the start + one per 20 km area within reach (8 in winter: Hotel High's closed car park drops its area; Far Peak is out of range)
    const fine = lats(calls.weather[1]!);
    expect(fine).toHaveLength(8); // the spots of the 7 areas that looked sunny (not Grey Peak's area); Bravo's area contributes two
    expect(fine).toContain('47.2450'); // Hidden Hill
    expect(fine).not.toContain('47.4000'); // Grey Peak
    expect(fine.length + lats(calls.weather[0]!).length).toBeLessThanOrEqual(400);
    expect(calls.osrm).toHaveLength(1);
    expect(decodeURIComponent(calls.osrm[0]!).split('/driving/')[1]!.split('?')[0]!.split(';')).toHaveLength(1 + 6); // start + 6 sunny spots
    expect(calls.stops).toHaveLength(6);
    expect(calls.connections.map((u) => new URL(u).searchParams.get('to')).sort()).toEqual(['Alpha Peak', 'Charlie Inn', 'Delta Town', 'Echo Hill', 'Golf Peak', 'Hidden Hill'].map((n) => `Stop ${n}`).sort());
    expect(calls.connections[0]).toContain('time=08%3A00');
    expect(calls.spots).toHaveLength(1);

    // — map
    await expect(page.locator('.sun-marker')).toHaveCount(5);
    await expect(page.locator('.home-marker')).toHaveCount(1);

    // — parking on demand, centred on the car park
    expect(calls.overpass).toHaveLength(0);
    await alpha.locator('details.park summary').click();
    await expect(alpha.locator('.parking li')).toHaveCount(5);
    await expect(alpha.locator('.parking li').first()).toContainText('120 spaces · Paid');
    expect(calls.overpass).toHaveLength(1);
    expect(decodeURIComponent(calls.overpass[0]!)).toContain('around:1000,47.04500,8.50000');
    await alpha.locator('details.park summary').click();
    await alpha.locator('details.park summary').click();
    expect(calls.overpass).toHaveLength(1);
  });

  test('clicking a map marker focuses its card', async ({ page }) => {
    await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('.sun-marker')).toHaveCount(5);
    await page.locator('.sun-marker').first().dispatchEvent('click');
    await expect(card(page, 'alpha')).toBeFocused();
  });

  test('summer: the same search includes the high car park that winter closes', async ({ page }) => {
    await freezeTime(page, '2026-07-15T10:00:00+02:00');
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(6);
    expect(await names(page)).toEqual(GREY_SUMMER_ORDER);
    expect(lats(calls.weather[0]!)).toHaveLength(1 + 9); // Hotel High's area counts in July
    expect(lats(calls.weather[1]!)).toHaveLength(9);
  });

  test('everything sunny: lookups stay inside the budget', async ({ page }) => {
    const spot = Object.fromEntries(Object.keys(GREY.spot).map((n) => [n, { sun: 5.5, car: 40, train: 200 }]));
    const calls = await mockApis(page, { homeSun: 0.5, spot });
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(9); // all but Far Peak (too far) and Hotel High (winter)
    expect(calls.weather).toHaveLength(2);
    expect(lats(calls.weather[1]!).length).toBeLessThanOrEqual(CONFIG.fineSpots);
    expect(calls.stops.length).toBeLessThanOrEqual(CONFIG.trainLookups);
    expect(calls.osrm).toHaveLength(1);
  });

  test('sunny start: banner only, no further lookups', async ({ page }) => {
    const calls = await mockApis(page, SUNNY_HOME);
    await page.goto('/');
    await expect(page.locator('#status .msg.stay-home')).toContainText('Stay put');
    await expect(page.locator('#status .msg.stay-home')).toContainText('3.0 h of sun');
    await expect(page.locator('li.card')).toHaveCount(0);
    await expect(page.locator('#map')).toBeHidden();
    expect(calls.weather).toHaveLength(1);
    expect(calls.osrm).toHaveLength(0);
    expect(calls.connections).toHaveLength(0);
  });

  test('grey everywhere: "Nothing found"', async ({ page }) => {
    const calls = await mockApis(page, GREY_EVERYWHERE);
    await page.goto('/');
    await expect(page.locator('#status .msg.none')).toContainText('Nothing found');
    await expect(page.locator('li.card')).toHaveCount(0);
    expect(calls.weather).toHaveLength(1);
    expect(calls.osrm).toHaveLength(0);
  });
});

test.describe('state survives a reload (sessionStorage)', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('same day + start: results, open parking, selected spot and scroll position come back without any API call', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(card(page, 'echo').locator('.conns li')).toHaveCount(3);

    await card(page, 'alpha').locator('details.park summary').click();
    await expect(card(page, 'alpha').locator('.parking li')).toHaveCount(5);
    await card(page, 'hidden').click(); // selects it (and scrolls it into view, smoothly)
    await settle(page);
    await page.evaluate(() => window.scrollTo(0, 260));
    await settle(page);
    await page.waitForTimeout(350); // the page saves the position shortly after scrolling stops
    const scrolled = await page.evaluate(() => Math.round(window.scrollY));
    expect(scrolled).toBeGreaterThan(100);

    const before = { total: calls.total(), spots: calls.spots.length };
    await page.reload();

    await expect(page.locator('li.card')).toHaveCount(5);
    expect(await names(page)).toEqual(GREY_ORDER);
    await expect(page.locator('#saved')).toContainText('Saved results from');
    await expect(card(page, 'echo').locator('.conns li')).toHaveCount(3);
    await expect(card(page, 'alpha').locator('details.park')).toHaveAttribute('open', '');
    await expect(card(page, 'alpha').locator('.parking li')).toHaveCount(5); // from the session cache
    await expect(card(page, 'hidden').locator('details.park')).not.toHaveAttribute('open', '');
    await expect(page.locator('.sun-marker[stroke="#c1121f"]')).toHaveCount(1); // the selected one is highlighted
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(scrolled - 6);
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBeLessThan(scrolled + 6);
    expect({ total: calls.total(), spots: calls.spots.length }).toEqual(before);
  });

  test('the selected day survives a reload, and each day keeps its own saved results', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);

    await page.locator('#day').fill('2026-12-21');
    await expect.poll(() => calls.weather.length).toBe(4);
    await expect(card(page, 'echo').locator('.conns li')).toHaveCount(3);
    const afterTwoSearches = calls.total();

    await page.reload();
    await expect(page.locator('#day')).toHaveValue('2026-12-21');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(page.locator('#saved')).toBeVisible();
    expect(calls.total()).toBe(afterTwoSearches);

    // back to the first day: also from the session, no new calls
    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(page.locator('#day')).toHaveValue('2026-12-18');
    await expect(page.locator('#saved')).toBeVisible();
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.total()).toBe(afterTwoSearches);
  });

  test('Refresh runs a new search instead of using the saved one', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await page.reload();
    await expect(page.locator('#saved')).toBeVisible();
    expect(calls.weather).toHaveLength(2);
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect.poll(() => calls.weather.length).toBe(4);
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(page.locator('#saved')).toHaveCount(0);
  });

  test('stay-put and nothing-found are restored too', async ({ page }) => {
    const calls = await mockApis(page, SUNNY_HOME);
    await page.goto('/');
    await expect(page.locator('#status .msg.stay-home')).toBeVisible();
    await page.reload();
    await expect(page.locator('#status .msg.stay-home')).toBeVisible();
    expect(calls.weather).toHaveLength(1);
  });

  test('errors are not saved: a reload after a failure searches again', async ({ page }) => {
    const sc = { ...GREY, failWeather: true };
    const calls = await mockApis(page, sc);
    await page.goto('/');
    await expect(page.locator('#status .msg.error')).toBeVisible();
    sc.failWeather = false;
    await page.reload();
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.weather.length).toBeGreaterThan(1);
  });

  for (const stale of ['2026-12-10', '2026-12-30', 'garbage']) {
    test(`a stored day that is no longer allowed (${stale}) falls back to tomorrow`, async ({ page }) => {
      await seedDay(page, stale);
      await mockApis(page, GREY);
      await page.goto('/');
      await expect(page.locator('#day')).toHaveValue('2026-12-18');
      await expect(page.locator('li.card')).toHaveCount(5);
    });
  }

  test('a still-valid stored day is restored', async ({ page }) => {
    await seedDay(page, '2026-12-22');
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#day')).toHaveValue('2026-12-22');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.weather[0]).toContain('start_date=2026-12-22');
  });
});

test.describe('failure paths', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('forecast down → error with Retry; retry works once the API is back', async ({ page }) => {
    const sc = { ...GREY, failWeather: true };
    await mockApis(page, sc);
    await page.goto('/');
    await expect(page.locator('#status .msg.error')).toContainText('Could not load the weather forecast');
    sc.failWeather = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('li.card')).toHaveCount(5);
  });

  test('spot list missing → error with Retry', async ({ page }) => {
    const sc = { ...GREY, failSpots: true };
    const calls = await mockApis(page, sc);
    await page.goto('/');
    await expect(page.locator('#status .msg.error')).toContainText('spot list');
    expect(calls.weather).toHaveLength(0);
    sc.failSpots = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('li.card')).toHaveCount(5);
  });

  test('drive times down → notice, ranks on train times', async ({ page }) => {
    await mockApis(page, { ...GREY, failOsrm: true });
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(page.locator('#status')).toContainText('results use train times only');
    expect(await names(page)).toEqual(GREY_TRAIN_ONLY_ORDER);
    await expect(card(page, 'alpha').locator('.chip[data-mode="car"]')).toContainText('–');
  });

  test('no station near the start → notice, ranks on drive times, no train calls', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [CONFIG.startStorageKey, JSON.stringify({ ...TEST_START, station: null })] as const); // runs after the beforeEach seed
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(page.locator('#status')).toContainText('No train station found near your start point');
    expect(await names(page)).toEqual(GREY_CAR_ONLY_ORDER);
    expect(calls.stops).toHaveLength(0);
    expect(calls.connections).toHaveLength(0);
    await expect(card(page, 'alpha').locator('.trains')).toContainText('No station near your start');
  });

  test('one connections call fails → that card says so but keeps the SBB link; others unaffected', async ({ page }) => {
    await mockApis(page, { ...GREY, failConnectionsTo: ['Stop Charlie Inn'] });
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(await names(page)).toEqual(GREY_ORDER);
    await expect(card(page, 'charlie').locator('.trains')).toContainText('Train connections unavailable');
    await expect(card(page, 'charlie').locator('a[href*="sbb.ch"]')).toHaveCount(1);
    await expect(card(page, 'alpha').locator('.conns li')).toHaveCount(3);
  });

  test('"More parking nearby" reads the build\'s static files when they exist: no Overpass call', async ({ page }) => {
    const calls = await mockApis(page, { ...GREY, parkingTiles: true });
    await page.goto('/');
    const alpha = card(page, 'alpha');
    await alpha.locator('details.park summary').click();
    const items = alpha.locator('.parking li');
    await expect(items).toHaveCount(3); // the 4th is just outside the 1 km radius
    await expect(items.nth(0)).toContainText('Tile lot north');
    await expect(items.nth(0)).toContainText('80 spaces · Free');
    await expect(items.nth(1)).toContainText('Fee unknown'); // the unnamed one, 107 m away
    await expect(items.nth(2)).toContainText('Tile garage'); // nearest first: the garage is about 270 m away
    await expect(items.nth(2)).toContainText('Multi-storey');
    await expect(items.nth(2)).toContainText('Paid');
    expect(calls.overpass).toHaveLength(0);
  });

  test('static parking files missing → falls back to Overpass', async ({ page }) => {
    const calls = await mockApis(page, GREY); // no parkingTiles: the files answer 404
    await page.goto('/');
    await card(page, 'alpha').locator('details.park summary').click();
    await expect(card(page, 'alpha').locator('.parking li')).toHaveCount(5);
    expect(calls.tiles.length).toBeGreaterThan(0);
    expect(calls.overpass).toHaveLength(1);
  });

  test('parking lookup fails → message on the card', async ({ page }) => {
    await mockApis(page, GREY);
    await page.route('https://overpass-api.de/**', (r) => r.fulfill({ status: 504, body: 'timeout' }));
    await page.goto('/');
    await card(page, 'alpha').locator('details.park summary').click();
    await expect(card(page, 'alpha').locator('.parking-box [data-state="error"]')).toBeVisible();
  });
});

test.describe('layout and safety', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('no horizontal scroll', async ({ page }) => {
    await mockApis(page, GREY);
    await page.goto('/');
    await expect(card(page, 'alpha').locator('.conns li')).toHaveCount(3);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(sw).toBeLessThanOrEqual(iw);
  });

  test('names and labels from the dataset and the APIs are rendered as text, never HTML', async ({ page }) => {
    const evil = '<img src=x onerror=window.__xss=1>';
    await mockApis(page, { ...GREY, mutateSpots: (s) => s.map((x) => (x.name === 'Alpha Peak' ? { ...x, name: evil, near: evil, park: { ...x.park, name: evil } } : x)) });
    await page.route('https://overpass-api.de/**', (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ elements: [{ type: 'node', id: 1, lat: 47.05, lon: 8.54, tags: { amenity: 'parking', name: evil } }] }) }),
    );
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(card(page, 'alpha').locator('h2')).toHaveText(evil);
    await expect(card(page, 'alpha')).toContainText(`near ${evil}`);
    await card(page, 'alpha').locator('details.park summary').click();
    await expect(card(page, 'alpha').locator('.parking li')).toContainText(evil);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(await page.locator('li.card img').count()).toBe(0);
  });
});
