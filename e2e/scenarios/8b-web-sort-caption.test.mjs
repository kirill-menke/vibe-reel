/* Desktop web client: the line under a poster in the Movies / Shows grid says
 * what the grid is sorted by (phone/src/lib/sortsub.js, used by the shared
 * Library screen). Sorted by Runtime a movie tile reads "1 h 32 min", sorted
 * by Rating "1990 · ★ 8.7"; the default sort keeps the year, except under a
 * show that is partly watched, which says how many episodes are left. The sort is
 * picked in the sort control's menu, once by mouse and once by keyboard, and
 * its direction is turned from the menu's last row by keyboard.
 * UI-agnostic: roles (menu, menuitemradio), tile labels and captions, the fake's world. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn, webKey } from '../lib/web.mjs';

const TICKS = 10_000_000;
const N = 8; // the first row at 1440 px
const SORT_BTN = '[role="toolbar"][aria-label="Sort and filter"] button';
const bySortName = (a, b) => (a.SortName < b.SortName ? -1 : a.SortName > b.SortName ? 1 : 0);
const yearOf = (m) => m.ProductionYear || m.PremiereDate.slice(0, 4);
const runtime = (m) => {
  const t = Math.max(1, Math.round(m.RunTimeTicks / TICKS / 60));
  const h = Math.floor(t / 60);
  return h ? h + ' h' + (t % 60 ? ' ' + (t % 60) + ' min' : '') : t + ' min';
};
const menuUp = (page) => page.waitFor(() => {
  const m = [...document.querySelectorAll('[role="menu"]')].find((x) => x.checkVisibility());
  return m && m.getAnimations().every((a) => a.playState !== 'running') && m.contains(document.activeElement);
}, { what: 'the sort menu with focus in it', timeout: 5000 });
const menuGone = (page) => page.waitFor(() => !document.querySelector('[role="menu"]'), { what: 'the sort menu closed', timeout: 5000 });

/* the first library tiles of the visible grid (pending tiles apart) once they are `names`:
 * [{ sub, fits }] — fits: the caption is not cut off */
const tiles = (page, names, what) => page.waitFor((names) => {
  const s = [...document.querySelectorAll('[data-route][data-key]')].find((x) => x.checkVisibility());
  if (!s || s.querySelector('.lib__grid.lib__dim')) return null;
  const all = [...s.querySelectorAll('.lib__grid .tile[role="link"]')].filter((e) => !/, (downloading|queued|importing|paused|problem|failed)$/.test(e.getAttribute('aria-label'))).slice(0, names.length);
  if (JSON.stringify(all.map((e) => e.getAttribute('aria-label'))) !== JSON.stringify(names)) return null;
  return all.map((e) => {
    const c = e.querySelector('.tile__sub');
    return { sub: c?.textContent.trim() || '', fits: !!c && c.scrollWidth <= c.clientWidth };
  });
}, { what, timeout: 8000 }, names);

test('web sort caption: Movies sorted by Runtime caption each tile with its runtime, by Rating (picked from the keyboard) with year and rating; Lowest first turns the order', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const movies = srv.world.list('Movie');
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { h1: 'Movies' });

  // the default sort: the year
  const added = movies.slice().sort((a, b) => (a.DateCreated < b.DateCreated ? 1 : a.DateCreated > b.DateCreated ? -1 : bySortName(a, b))).slice(0, N);
  let got = await tiles(page, added.map((m) => m.Name), 'the grid by date added');
  assert.deepEqual(got.map((x) => x.sub), added.map((m) => String(yearOf(m))), 'Recently added: the year');

  // Runtime by mouse: the runtime instead of the year
  const short = movies.slice().sort((a, b) => a.RunTimeTicks - b.RunTimeTicks || bySortName(a, b)).slice(0, N);
  await clickOn(page, SORT_BTN, /^Recently added/);
  await menuUp(page);
  await clickOn(page, '[role="menuitemradio"]', /^Runtime$/, { scope: 'doc' });
  await menuGone(page);
  got = await tiles(page, short.map((m) => m.Name), 'the grid by runtime');
  t.log(JSON.stringify(got.map((x) => x.sub)));
  assert.deepEqual(got.map((x) => x.sub), short.map(runtime), 'Runtime: each tile says how long the film is');
  assert(got.every((x) => x.fits), 'the runtime fits its line');

  // Rating by keyboard: Enter on the sort control, arrows to Rating, Enter
  const best = movies.slice().sort((a, b) => b.CommunityRating - a.CommunityRating || bySortName(a, b)).slice(0, N);
  await page.eval((css) => [...document.querySelectorAll(css)].find((b) => b.checkVisibility() && /^Runtime/.test(b.textContent.trim())).focus(), SORT_BTN);
  await webKey(page, 'Enter');
  await menuUp(page);
  assert.equal(await page.eval(() => document.activeElement?.textContent.trim()), 'Recently added', 'focus starts on the first sort');
  for (let i = 0; i < 6; i++) {
    if (await page.eval(() => document.activeElement?.textContent.trim() === 'Rating')) break;
    await webKey(page, 'ArrowDown');
  }
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('role') + ' ' + document.activeElement?.textContent.trim()), 'menuitemradio Rating', 'the arrows reach Rating');
  await webKey(page, 'Enter');
  await menuGone(page);
  assert.equal(await page.eval((css) => document.activeElement?.matches(css) && document.activeElement.textContent.trim(), SORT_BTN), 'Rating', 'focus is back on the sort control, which reads Rating');
  got = await tiles(page, best.map((m) => m.Name), 'the grid by rating');
  t.log(JSON.stringify(got.map((x) => x.sub)));
  assert.deepEqual(got.map((x) => x.sub), best.map((m) => yearOf(m) + ' · ★ ' + m.CommunityRating.toFixed(1)), 'Rating: each tile says its year and rating');
  assert(got.every((x) => x.fits), 'year and rating fit their line');

  // the other direction by keyboard: Enter on the sort control, End, Enter
  const worst = movies.slice().sort((a, b) => a.CommunityRating - b.CommunityRating || bySortName(a, b)).slice(0, N);
  await webKey(page, 'Enter');
  await menuUp(page);
  await webKey(page, 'End');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-checked') + ' ' + document.activeElement?.textContent.trim()), 'false Lowest first', 'the last row is the other direction');
  await webKey(page, 'Enter');
  await menuGone(page);
  assert.equal(await page.eval((css) => document.activeElement?.matches(css) && document.activeElement.textContent.replace(/\s+/g, ' ').replace(/ ?· /, ' · ').trim(), SORT_BTN), 'Rating · lowest first', 'the sort control says the order is turned');
  got = await tiles(page, worst.map((m) => m.Name), 'the grid by rating, lowest first');
  assert.deepEqual(got.map((x) => x.sub), worst.map((m) => yearOf(m) + ' · ★ ' + m.CommunityRating.toFixed(1)));
});

test('web sort caption: in the Shows grid a partly watched show says how many episodes are left, the others keep the year', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  await bootWeb(t, { path: '/shows' });
  await waitRoute(page, 'shows', { h1: 'Shows' });

  const want = ['Paper Kingdom', 'Electric Orchard', 'The Hollow Signal', 'Velvet Archive', 'Restless Comet'];
  const got = await page.waitFor((names) => {
    const s = [...document.querySelectorAll('[data-route][data-key]')].find((x) => x.checkVisibility());
    if (!s || s.querySelector('.lib__grid.lib__dim')) return null;
    const out = names.map((n) => {
      const e = [...s.querySelectorAll('.lib__grid .tile[role="link"]')].find((x) => x.getAttribute('aria-label') === n);
      const c = e?.querySelector('.tile__sub');
      return c ? { sub: c.textContent.trim(), fits: c.scrollWidth <= c.clientWidth, bar: !!e.querySelector('.tile__progress') } : null;
    });
    return out.every(Boolean) ? out : null;
  }, { what: 'the Shows grid', timeout: 8000 }, want);
  t.log(JSON.stringify(got));
  const year = (n) => String(yearOf(srv.world.byName('Series', n)));
  // seed: Paper Kingdom 6 of 12 episodes watched, Electric Orchard 4 of 10
  assert.deepEqual(got.map((x) => x.sub), ['6 episodes left', '6 episodes left', year('The Hollow Signal'), year('Velvet Archive'), year('Restless Comet')]);
  assert.deepEqual(got.map((x) => x.bar), [true, true, false, false, false], 'the count sits under the tiles that draw the progress bar, and only there');
  assert(got.every((x) => x.fits), 'the caption fits its line');
});
