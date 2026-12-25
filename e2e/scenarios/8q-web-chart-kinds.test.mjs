/* Desktop web client: a chart that ranks movies and shows has them under a
 * switch, one list at a time: a tab list over the grid, which is its panel,
 * for the arrow keys as for the mouse. From deep in one list the other starts
 * at its top, under the switch, and goes on filling in as it is scrolled.
 * A film page has its details beside the synopsis in a wide window and below
 * the page in a narrow one.
 * UI-agnostic: roles, names, positions. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn, webKey } from '../lib/web.mjs';

/* the chart on screen: its switch, the panel it names, that panel's tiles, where things stand */
const chart = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const tabs = [...route.querySelectorAll('[role="tablist"] [role="tab"]')];
  const on = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
  const panel = on && document.getElementById(on.getAttribute('aria-controls'));
  const tiles = [...(panel?.querySelectorAll('.tile[role="link"]') || [])];
  return {
    tabs: tabs.map((t) => t.textContent.trim()),
    on: on?.textContent.trim() ?? null,
    focus: tabs.includes(document.activeElement) ? document.activeElement.textContent.trim() : null,
    panel: panel?.getAttribute('role') === 'tabpanel' && panel.getAttribute('aria-labelledby') === on.id,
    tiles: tiles.map((e) => e.getAttribute('aria-label').split(',')[0]),
    switchTop: Math.round(on?.getBoundingClientRect().top ?? -1),
    firstTop: Math.round(tiles[0]?.getBoundingClientRect().top ?? -1),
    h: innerHeight
  };
});

test('web chart: IMDb\'s Top 250 lists its movies or its shows under a switch, by mouse and by arrow keys; from deep in the movies the shows start under the switch', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const [movies, shows] = srv.world.ml.charts['imdb-top'].sections.map((s) => s.entries.map((e) => e.title));
  await bootWeb(t, { path: '/search' });
  await waitRoute(page, 'search');
  await clickOn(page, 'button', /^IMDb Top 250/);
  await waitRoute(page, 'chart', { h1: 'IMDb Top 250', path: /^\/search\/chart\/imdb-top/ });
  const is = (kind, first) => page.waitFor((kind, first) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const on = [...route.querySelectorAll('[role="tab"]')].find((x) => x.getAttribute('aria-selected') === 'true');
    const panel = on && document.getElementById(on.getAttribute('aria-controls'));
    return on?.textContent.trim() === kind && panel?.querySelector('.tile[role="link"]')?.getAttribute('aria-label').startsWith(first);
  }, { what: 'the list of ' + kind, timeout: 8000 }, kind, first);
  await is('Movies', movies[0]);
  let c = await chart(page);
  assert.deepEqual([c.tabs, c.on, c.panel], [['Movies', 'Shows'], 'Movies', true]);
  assert(c.tiles.length >= 24 && c.tiles.every((x, i) => x === movies[i]), 'the movies, in order');

  // to the last movie, filled in on the way
  await page.waitFor((n) => {
    const s = [...document.querySelectorAll('.screen.chart')].find((e) => e.checkVisibility());
    s.scrollTop = s.scrollHeight;
    return s.querySelectorAll('.chart__grid .tile[role="link"]').length === n;
  }, { what: 'all the movies', timeout: 10000, interval: 100 }, movies.length);
  // the switch is off the screen: the keyboard still reaches it
  await page.eval(() => [...document.querySelectorAll('[role="tab"]')].find((x) => x.checkVisibility() && x.getAttribute('aria-selected') === 'true').focus({ preventScroll: true }));
  await webKey(page, 'ArrowRight');
  await is('Shows', shows[0]);
  c = await chart(page);
  assert.deepEqual([c.on, c.focus, c.panel, c.tiles], ['Shows', 'Shows', true, shows], 'the shows, the focus with them');
  assert(c.switchTop > 0 && c.switchTop < c.firstTop && c.firstTop < c.h / 2, 'the list starts under the switch: ' + JSON.stringify([c.switchTop, c.firstTop]));

  await clickOn(page, '[role="tab"]', /^Movies$/);
  await is('Movies', movies[0]);
  await page.waitFor((n) => {
    const s = [...document.querySelectorAll('.screen.chart')].find((e) => e.checkVisibility());
    s.scrollTop = s.scrollHeight;
    return s.querySelectorAll('.chart__grid .tile[role="link"]').length === n;
  }, { what: 'the movies filled in again', timeout: 10000, interval: 100 }, movies.length);
  assert.deepEqual((await chart(page)).tiles, movies);
});

test('web movie page: the details stand beside the synopsis, above the cast; in a narrow window they follow the page', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = srv.world.list('Movie').find((x) => x.Overview && x.People?.length);
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  const at = () => page.waitFor(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const box = (e) => { const r = e?.getBoundingClientRect(); return r && r.height ? { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) } : null; };
    const o = { text: box(route.querySelector('.overview-wrap')), details: box(route.querySelector('[aria-label="Details"]')), cast: box([...route.querySelectorAll('h2')].find((h) => /^Cast/.test(h.textContent.trim()))) };
    return o.text && o.details && o.cast && { ...o, w: innerWidth, sideways: route.querySelector('main').scrollWidth > route.querySelector('main').clientWidth };
  }, { what: 'the page', timeout: 10000 });
  const wide = await at();
  assert(wide.details.l >= wide.text.r && wide.details.t < wide.text.b && wide.details.b > wide.text.t && wide.details.r <= wide.w, 'beside the synopsis: ' + JSON.stringify(wide));
  assert(wide.cast.t >= wide.details.b && !wide.sideways, 'the cast below both: ' + JSON.stringify(wide));
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.frames(2);
  const narrow = await at();
  assert(narrow.details.t > narrow.cast.b && !narrow.sideways, 'below the cast: ' + JSON.stringify(narrow));
});
