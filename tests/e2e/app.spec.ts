import { expect, test, type Page } from '@playwright/test';
import { CONFIG } from '../../src/config';
import { DESTINATIONS } from '../../src/data/destinations';
import { freezeTime, GREY, GREY_CAR_ONLY_ORDER, GREY_EVERYWHERE, GREY_ORDER, GREY_TRAIN_ONLY_ORDER, mockApis, seedStart, SUNNY_HOME, TEST_START } from './mocks';

const station = (id: string) => DESTINATIONS.find((d) => d.id === id)!.station;
const cardIds = (page: Page) => page.locator('li.card').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
const toParams = (urls: string[]) => urls.map((u) => new URL(u).searchParams.get('to'));
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), CONFIG.startStorageKey);

test.beforeEach(async ({ page }) => {
  await freezeTime(page);
});

test.describe('start point (no built-in default)', () => {
  test('first visit: asks for a start, makes no forecast call until one is entered', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#status .msg.setup')).toContainText('Where are you starting from?');
    await expect(page.locator('#start-label')).toHaveText('not set');
    await expect(page.locator('#start-q')).toBeVisible();
    await expect(page.locator('li.card')).toHaveCount(0);
    expect(calls.weather).toHaveLength(0);

    // the day controls don't bypass it
    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(page.locator('#status .msg.setup')).toBeVisible();
    expect(calls.weather).toHaveLength(0);
  });

  test('entered start is remembered in this browser and used as the default after reload', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await page.locator('#start-q').fill('Baden');
    await page.getByRole('button', { name: 'Use' }).click();

    await expect(page.locator('#start-label')).toHaveText('Baden, Bezirk Baden, Aargau');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.weather.at(-1)).toContain('latitude=47.4733,');
    expect(calls.weather.at(-1)).toContain('elevation=385,'); // looked up for the start
    expect(calls.connections.at(-1)).toContain('from=Baden');
    expect(JSON.parse((await stored(page))!)).toMatchObject({ label: 'Baden, Bezirk Baden, Aargau', lat: 47.4733, lon: 8.3062, station: 'Baden' });

    await page.reload();
    await expect(page.locator('#start-label')).toHaveText('Baden, Bezirk Baden, Aargau');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.nominatim).toHaveLength(1); // no new lookup: it came from storage
  });

  test('changing the start replaces the remembered one', async ({ page }) => {
    await seedStart(page);
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#start-label')).toHaveText(TEST_START.label);
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(calls.weather[0]).toContain(`latitude=${TEST_START.lat},`);

    await page.locator('#start-details summary').click();
    await page.locator('#start-q').fill('Baden');
    await page.getByRole('button', { name: 'Use' }).click();
    await expect(page.locator('#start-label')).toHaveText('Baden, Bezirk Baden, Aargau');
    await expect.poll(() => calls.weather.length).toBe(2);
    expect(JSON.parse((await stored(page))!).label).toBe('Baden, Bezirk Baden, Aargau');
  });

  test('corrupt stored value is ignored → treated like a first visit', async ({ page }) => {
    await seedStart(page, '{"label":"x","lat":"oops"}');
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#status .msg.setup')).toBeVisible();
    expect(calls.weather).toHaveLength(0);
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
    await expect.poll(() => calls.weather.length).toBe(2);
    expect(calls.weather[1]).toContain('start_date=2026-12-21');
    await expect(page.locator('li.card').first()).toBeVisible();
    expect(calls.connections.at(-1)).toContain('date=2026-12-21');

    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(day).toHaveValue('2026-12-18');
    await expect.poll(() => calls.weather.length).toBe(3);
  });

  test('+7 works; +8 and past days are refused without any API call', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('li.card').first()).toBeVisible();
    const before = calls.weather.length;

    await page.locator('#day').fill('2026-12-24');
    await expect.poll(() => calls.weather.length).toBe(before + 1);

    await page.locator('#day').fill('2026-12-25');
    await expect(page.locator('#status .msg.error')).toContainText('Pick a day between Thu 17 Dec and Thu 24 Dec');
    await expect(page.locator('li.card')).toHaveCount(0);
    await page.locator('#day').fill('2026-12-16');
    await expect(page.locator('#status .msg.error')).toBeVisible();
    expect(calls.weather.length).toBe(before + 1);
  });
});

test.describe('results', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('grey start: ranked on live fastest mode, 3 connections per card, map markers, lazy parking', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    await page.goto('/');

    await expect(page.locator('li.card')).toHaveCount(5);
    expect(await cardIds(page)).toEqual(GREY_ORDER);
    await expect(page.locator('#status .msg.ok')).toContainText('Grey here (1.0 h of sun on Fri 18 Dec)');
    await expect(page.locator('#status .msg.ok')).toContainText('5 sunny places');

    await expect(page.locator('#card-rigi .sun')).toHaveAttribute('data-sun', '5.8');
    await expect(page.locator('#card-bachtel .sun')).toHaveAttribute('data-sun', '4.0');
    await expect(page.locator('#card-saentis')).toHaveCount(0);
    await expect(page.locator('#card-davos')).toHaveCount(0);

    // live train time feeds the chips and the ranking
    await expect(page.locator('#card-rigi .chip.fastest')).toHaveAttribute('data-mode', 'car');
    await expect(page.locator('#card-rigi .chip[data-mode="train"]')).toContainText('1h 50');
    await expect(page.locator('#card-lugano .chip.fastest')).toHaveAttribute('data-mode', 'train');

    for (const id of GREY_ORDER) {
      await expect(page.locator(`#card-${id} .conns li`)).toHaveCount(3);
      await expect(page.locator(`#card-${id} a[href*="sbb.ch"]`)).toHaveAttribute('href', /von=Z%C3%BCrich\+Oerlikon.*datum=18\.12\.2026/);
    }
    await expect(page.locator('#card-rigi .conns li').first()).toContainText('08:07 → 09:57');

    // lookups only for sunny places (davos yes, säntis no), one forecast + one routing call
    expect(calls.weather).toHaveLength(1);
    expect(calls.osrm).toHaveLength(1);
    expect(toParams(calls.connections).sort()).toEqual(['rigi', 'pilatus', 'bachtel', 'lugano', 'engelberg', 'davos'].map(station).sort());
    expect(calls.connections[0]).toContain('time=08%3A00');

    await expect(page.locator('.sun-marker')).toHaveCount(5);
    await expect(page.locator('.home-marker')).toHaveCount(1);

    expect(calls.overpass).toHaveLength(0);
    await page.locator('#card-rigi details.park summary').click();
    await expect(page.locator('#card-rigi .parking li')).toHaveCount(5);
    await expect(page.locator('#card-rigi .parking li').first()).toContainText('120 spaces · Paid');
    await page.locator('#card-rigi details.park summary').click();
    await page.locator('#card-rigi details.park summary').click();
    expect(calls.overpass).toHaveLength(1);
  });

  test('clicking a map marker focuses its card', async ({ page }) => {
    await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('.sun-marker')).toHaveCount(5);
    await page.locator('.sun-marker').first().dispatchEvent('click');
    await expect(page.locator('#card-rigi')).toBeFocused();
  });

  test('everything sunny: travel lookups capped, at most 10 cards', async ({ page }) => {
    const dest = Object.fromEntries(DESTINATIONS.map((d) => [d.id, { sun: 5, car: 40, train: 200 }]));
    const calls = await mockApis(page, { homeSun: 0.5, dest });
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(10);
    await expect(page.locator('.sun-marker')).toHaveCount(10);
    expect(calls.connections).toHaveLength(CONFIG.maxTravelLookups);
    expect(calls.osrm).toHaveLength(1);
  });

  test('sunny start: banner only, no travel lookups', async ({ page }) => {
    const calls = await mockApis(page, SUNNY_HOME);
    await page.goto('/');
    await expect(page.locator('#status .msg.stay-home')).toContainText('Stay put');
    await expect(page.locator('#status .msg.stay-home')).toContainText('3.0 h of sun');
    await expect(page.locator('li.card')).toHaveCount(0);
    await expect(page.locator('#map')).toBeHidden();
    expect(calls.osrm).toHaveLength(0);
    expect(calls.connections).toHaveLength(0);
  });

  test('grey everywhere: "Nothing found", no travel lookups', async ({ page }) => {
    const calls = await mockApis(page, GREY_EVERYWHERE);
    await page.goto('/');
    await expect(page.locator('#status .msg.none')).toContainText('Nothing found');
    await expect(page.locator('li.card')).toHaveCount(0);
    expect(calls.osrm).toHaveLength(0);
    expect(calls.connections).toHaveLength(0);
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

  test('drive times down → notice, ranks on train times', async ({ page }) => {
    await mockApis(page, { ...GREY, failOsrm: true });
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(page.locator('#status')).toContainText('results use train times only');
    expect(await cardIds(page)).toEqual(GREY_TRAIN_ONLY_ORDER);
    await expect(page.locator('#card-rigi .chip[data-mode="car"]')).toContainText('–');
  });

  test('no station near the start → notice, ranks on drive times, no train calls', async ({ page }) => {
    const calls = await mockApis(page, GREY);
    // runs after beforeEach's seed on every load: a start without a station
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [CONFIG.startStorageKey, JSON.stringify({ ...TEST_START, station: null })] as const);
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    await expect(page.locator('#status')).toContainText('No train station found near your start point');
    expect(await cardIds(page)).toEqual(GREY_CAR_ONLY_ORDER);
    expect(calls.connections).toHaveLength(0);
    await expect(page.locator('#card-rigi .trains')).toContainText('Train connections unavailable');
  });

  test('one connections call fails → ranked by car, card says so, other cards unaffected', async ({ page }) => {
    await mockApis(page, { ...GREY, failConnectionsTo: [station('pilatus')] });
    await page.goto('/');
    await expect(page.locator('li.card')).toHaveCount(5);
    expect(await cardIds(page)).toEqual(GREY_ORDER);
    await expect(page.locator('#card-pilatus .trains')).toContainText('Train connections unavailable');
    await expect(page.locator('#card-pilatus a[href*="sbb.ch"]')).toHaveCount(1);
    await expect(page.locator('#card-rigi .conns li')).toHaveCount(3);
  });

  test('parking lookup fails → message on the card', async ({ page }) => {
    await mockApis(page, GREY);
    await page.route('https://overpass-api.de/**', (r) => r.fulfill({ status: 504, body: 'timeout' }));
    await page.goto('/');
    await page.locator('#card-rigi details.park summary').click();
    await expect(page.locator('#card-rigi .parking-box [data-state="error"]')).toBeVisible();
  });
});

test.describe('layout and safety', () => {
  test.beforeEach(async ({ page }) => seedStart(page));

  test('no horizontal scroll', async ({ page }) => {
    await mockApis(page, GREY);
    await page.goto('/');
    await expect(page.locator('#card-rigi .conns li')).toHaveCount(3);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(sw).toBeLessThanOrEqual(iw);
  });

  test('API-supplied text is rendered as text, never HTML', async ({ page }) => {
    await mockApis(page, GREY);
    await page.route('https://overpass-api.de/**', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ elements: [{ type: 'node', id: 1, lat: 47.05, lon: 8.54, tags: { amenity: 'parking', name: '<img src=x onerror=window.__xss=1>' } }] }),
      }),
    );
    await page.goto('/');
    await page.locator('#card-rigi details.park summary').click();
    await expect(page.locator('#card-rigi .parking li')).toContainText('<img src=x');
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });
});
