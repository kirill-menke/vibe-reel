/* Desktop web client: the line under a poster in the Movies / Shows grid says
 * what the grid is sorted by (phone/src/lib/sortsub.js, used by the shared
 * Library screen). Sorted by Runtime a movie tile reads "1 h 32 min", sorted
 * by Rating "1990 · ★ 8.7"; the default sort keeps the year. The sort is
 * picked in the Sort & filter dialog, once by mouse and once by keyboard.
 * UI-agnostic: roles (dialog, radio), tile labels and captions, the fake's world. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn, webKey, dialogUp, dialogGone } from '../lib/web.mjs';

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

test('web sort caption: Movies sorted by Runtime caption each tile with its runtime, by Rating (picked from the keyboard) with year and rating', { app: 'web', timeout: 60000 }, async (t) => {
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
  await dialogUp(page, 'Sort & filter');
  await clickOn(page, '[role="radio"]', /^Runtime$/, { scope: 'dialog' });
  await clickOn(page, 'button', /^Show \d+ movies$/, { scope: 'dialog' });
  await dialogGone(page, 'Sort & filter');
  got = await tiles(page, short.map((m) => m.Name), 'the grid by runtime');
  t.log(JSON.stringify(got.map((x) => x.sub)));
  assert.deepEqual(got.map((x) => x.sub), short.map(runtime), 'Runtime: each tile says how long the film is');
  assert(got.every((x) => x.fits), 'the runtime fits its line');

  // Rating by keyboard: Enter on the sort control, arrows to Rating, Enter on Show N
  const best = movies.slice().sort((a, b) => b.CommunityRating - a.CommunityRating || bySortName(a, b)).slice(0, N);
  await page.eval((css) => [...document.querySelectorAll(css)].find((b) => b.checkVisibility() && /^Runtime/.test(b.textContent.trim())).focus(), SORT_BTN);
  await webKey(page, 'Enter');
  await dialogUp(page, 'Sort & filter');
  await page.eval(() => [...document.querySelectorAll('[role="dialog"] [role="radio"]')].find((r) => r.checkVisibility() && r.getAttribute('aria-checked') === 'true').focus());
  for (let i = 0; i < 6; i++) {
    if (await page.eval(() => document.activeElement?.getAttribute('role') === 'radio' && document.activeElement.textContent.trim() === 'Rating')) break;
    await webKey(page, 'ArrowUp');
  }
  assert.equal(await page.eval(() => document.activeElement?.textContent.trim()), 'Rating', 'the arrows reach Rating');
  if (await page.eval(() => document.activeElement.getAttribute('aria-checked') !== 'true')) await webKey(page, 'Space');
  await page.waitFor(() => [...document.querySelectorAll('[role="dialog"] [role="radio"]')].find((r) => r.textContent.trim() === 'Rating')?.getAttribute('aria-checked') === 'true', { what: 'Rating checked' });
  await page.eval(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.checkVisibility() && /^Show \d+ movies$/.test(b.textContent.trim())).focus());
  await webKey(page, 'Enter');
  await dialogGone(page, 'Sort & filter');
  got = await tiles(page, best.map((m) => m.Name), 'the grid by rating');
  t.log(JSON.stringify(got.map((x) => x.sub)));
  assert.deepEqual(got.map((x) => x.sub), best.map((m) => yearOf(m) + ' · ★ ' + m.CommunityRating.toFixed(1)), 'Rating: each tile says its year and rating');
  assert(got.every((x) => x.fits), 'year and rating fit their line');
});
