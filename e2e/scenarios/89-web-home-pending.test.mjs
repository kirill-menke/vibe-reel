/* Desktop web client: on Home a requested title that Jellyfin does not have
 * yet leads the Recently Added rail of its kind (phone/src/screens/Home.svelte,
 * `pendMovies` / `pendShows`), with its status, and opens its pending page by
 * Enter and by click. Its caption is its tile's in the Shows grid. Its menu is
 * the grid tile's (Open, Open in new tab, Cancel download…), by
 * right-click and by Shift+F10. A download for a title the library already
 * has stays that title's badge.
 * Seed: Glass Meridian Rising (movie, downloading), Paper Lanterns (show,
 * queued), and one episode of Northern Line (in the library) downloading.
 * UI-agnostic: the rails' headings, the tiles' names and captions, the address. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn, webKey, historyBack, menuItems, openSection } from '../lib/web.mjs';

const TILE = '[role="link"][aria-label], [role="button"][aria-label]';

/* a tile's caption under its title */
const CAPTION = '.tile__sub';

/* Recently Added <kind> on the shown page: its tiles' names in order, each tile's caption and corner badge */
const railView = (page, kind) => page.eval((kind, sel) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const rail = [...(route?.querySelectorAll('section') || [])].find((s) => (s.querySelector('h2')?.textContent || '').replace(/\s+/g, '') === 'RecentlyAdded' + kind);
  if (!rail) return null;
  return [...rail.querySelectorAll(sel.tile)].filter((e) => e.checkVisibility()).map((e) => ({
    name: e.getAttribute('aria-label'),
    sub: e.querySelector(sel.caption)?.textContent.trim() || '',
    badge: e.querySelector('[aria-label$="downloading"]')?.getAttribute('aria-label') || null,
    left: Math.round(e.getBoundingClientRect().left)
  }));
}, kind, { tile: TILE, caption: CAPTION });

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
  assert.match(movies[0].name, /^Glass Meridian Rising, Downloading \d+%, (\d+ h )?\d+ min left$/);
  assert(movies[0].left >= 0 && movies[0].left < movies[1].left, 'the pending tile is in view at the head of a rail that scrolls: ' + movies[0].left);
  assert.equal(movies.filter((m) => /^Glass Meridian Rising/.test(m.name)).length, 1, 'once');
  assert(movies.length > 1 && !/,/.test(movies[1].name), 'the library\'s newest movies follow');
  assert.equal(shows[0].name, 'Paper Lanterns, Queued');
  assert.equal(shows[0].sub, 'S1 · 1 episode', 'the caption says what is coming, not the status the poster shows');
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

  // the Shows grid captions the same title alike
  await openSection(page, 'Shows');
  const gridSub = await page.waitFor((sel) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const tile = [...(route?.querySelectorAll(sel.tile) || [])].find((e) => /^Paper Lanterns\b/.test(e.getAttribute('aria-label') || ''));
    return tile?.querySelector(sel.caption)?.textContent.trim() || null;
  }, { what: 'Paper Lanterns in the Shows grid', timeout: 10000 }, { tile: TILE, caption: CAPTION });
  assert.equal(gridSub, shows[0].sub);
});

const menuUp = (page) => page.waitFor(() => {
  const m = [...document.querySelectorAll('[role="menu"]')].find((x) => x.checkVisibility());
  return m && [...m.querySelectorAll('[role="menuitem"]')].length && true;
}, { what: 'a context menu', timeout: 5000 });
const menuGone = (page) => page.waitFor(() => ![...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility()), { what: 'the menu closed', timeout: 5000 });

test('web home pending: the tile has the grid tile\'s menu by right-click and by Shift+F10; Cancel download… asks first, then the tile leaves the rail', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const cancels = () => srv.requests({ origin: 'ml', method: 'DELETE', path: '/api/activity/' });
  await bootWeb(t, { path: '/' });
  await waitRoute(page, 'home');
  await pendingLeads(page, 'Movies', /^Glass Meridian Rising, /);

  // pointer
  await clickOn(page, '[aria-label^="Glass Meridian Rising, "]', /./, { button: 'right' });
  await menuUp(page);
  assert.deepEqual(await menuItems(page), ['Open', 'Open in new tab', 'Cancel download…']);
  await webKey(page, 'Escape');
  await menuGone(page);
  await waitRoute(page, 'home', { path: '/' });

  // keyboard
  await page.eval(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    route.querySelector('[aria-label^="Glass Meridian Rising, "]').focus();
  });
  await page.s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await menuUp(page);
  await page.waitFor(() => document.activeElement?.getAttribute('role') === 'menuitem', { what: 'focus in the menu', timeout: 5000 });
  assert.deepEqual(await menuItems(page), ['Open', 'Open in new tab', 'Cancel download…']);
  await webKey(page, 'End');
  await webKey(page, 'Enter');
  const ask = await page.waitFor(() => {
    const d = [...document.querySelectorAll('[role="alertdialog"]')].find((x) => x.checkVisibility());
    return d && d.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') && d.textContent.replace(/\s+/g, ' ').trim();
  }, { what: 'the question', timeout: 8000 });
  assert.match(ask, /^Cancel “Glass Meridian Rising”\? What has arrived so far is deleted\./);
  assert.equal(cancels().length, 0, 'nothing sent before the answer');
  await clickOn(page, '[role="alertdialog"] button', /^Cancel download$/, { scope: 'doc' });
  await page.waitFor(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return route && !route.querySelector('[aria-label^="Glass Meridian Rising, "]');
  }, { what: 'the cancelled title left Home', timeout: 15000 });
  assert.deepEqual(cancels().map((e) => [e.path, e.status]), [['/api/activity/movie/900001', 200]]);
});
