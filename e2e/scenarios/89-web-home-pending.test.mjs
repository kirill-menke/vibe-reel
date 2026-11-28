/* Desktop web client: on Home a requested title that Jellyfin does not have
 * yet leads the Recently Added rail of its kind (phone/src/screens/Home.svelte,
 * `pendMovies` / `pendShows`), with its status, and opens its pending page by
 * Enter and by click. A download for a title the library already has stays
 * that title's badge.
 * Seed: Glass Meridian Rising (movie, downloading), Paper Lanterns (show,
 * queued), and one episode of Northern Line (in the library) downloading.
 * UI-agnostic: the rails' headings, the tiles' names, the address. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn, webKey, historyBack } from '../lib/web.mjs';

const TILE = '[role="link"][aria-label], [role="button"][aria-label]';

/* Recently Added <kind> on the shown page: its tiles' names in order, and each tile's corner badge */
const railView = (page, kind) => page.eval((kind, sel) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const rail = [...(route?.querySelectorAll('section') || [])].find((s) => (s.querySelector('h2')?.textContent || '').replace(/\s+/g, '') === 'RecentlyAdded' + kind);
  if (!rail) return null;
  return [...rail.querySelectorAll(sel)].filter((e) => e.checkVisibility()).map((e) => ({
    name: e.getAttribute('aria-label'),
    badge: e.querySelector('[aria-label$="downloading"]')?.getAttribute('aria-label') || null,
    left: Math.round(e.getBoundingClientRect().left)
  }));
}, kind, TILE);

const pendingLeads = (page, kind, re) => page.waitFor((kind, src, sel) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const rail = [...(route?.querySelectorAll('section') || [])].find((s) => (s.querySelector('h2')?.textContent || '').replace(/\s+/g, '') === 'RecentlyAdded' + kind);
  return new RegExp(src).test(rail?.querySelector(sel)?.getAttribute('aria-label') || '');
}, { what: 'a pending tile at the head of Recently Added ' + kind, timeout: 10000 }, kind, re.source, TILE);

test('web home pending: a requested movie and show lead Recently Added with their status; a show in the library keeps its badge; Enter and a click open the pending page', { app: 'web' }, async (t) => {
  const { page } = t;
  await bootWeb(t, { path: '/' });
  await waitRoute(page, 'home');
  await pendingLeads(page, 'Movies', /^Glass Meridian Rising, /);
  await pendingLeads(page, 'Shows', /^Paper Lanterns, /);

  const movies = await railView(page, 'Movies');
  const shows = await railView(page, 'Shows');
  t.log(JSON.stringify({ movies: movies.slice(0, 3), shows }));
  assert.match(movies[0].name, /^Glass Meridian Rising, Downloading \d+%$/);
  assert(movies[0].left >= 0 && movies[0].left < movies[1].left, 'the pending tile is in view at the head of a rail that scrolls: ' + movies[0].left);
  assert.equal(movies.filter((m) => /^Glass Meridian Rising/.test(m.name)).length, 1, 'once');
  assert(movies.length > 1 && !/,/.test(movies[1].name), 'the library\'s newest movies follow');
  assert.equal(shows[0].name, 'Paper Lanterns, Queued');
  const nl = shows.filter((s) => /^Northern Line/.test(s.name));
  assert.deepEqual(nl.map((s) => [s.name, s.badge]), [['Northern Line', '1 downloading']], 'a show in the library is one normal tile with its count');

  // keyboard: the pending tile is a tab stop, Enter opens its page
  const focused = await page.eval(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const el = route.querySelector('[aria-label^="Glass Meridian Rising, "]');
    el.focus();
    return document.activeElement === el && el.tabIndex === 0;
  });
  assert(focused, 'the pending tile takes focus');
  await webKey(page, 'Enter');
  await waitRoute(page, 'pending', { h1: 'Glass Meridian Rising', path: '/pending/' + encodeURIComponent('movie:900001') });
  await historyBack(page);
  await waitRoute(page, 'home', { path: '/' });
  await pendingLeads(page, 'Shows', /^Paper Lanterns, /);

  // pointer
  await clickOn(page, '[aria-label^="Paper Lanterns, "]');
  await waitRoute(page, 'pending', { h1: 'Paper Lanterns', path: '/pending/' + encodeURIComponent('tv:400001') });
});
