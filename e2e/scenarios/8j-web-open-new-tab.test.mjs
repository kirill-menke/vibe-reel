/* Desktop web client: "Open in new tab" in a tile's menu
 * (web/src/lib/tabintent.js; the `__WEB__` branches of
 * phone/src/screens/Library.svelte, phone/src/screens/Home.svelte and
 * phone/src/lib/pendmenu.js). The app's menu replaces the browser's on a
 * right-click, so the item under the one that opens the page asks the browser
 * for that page in a new tab; the grid or Home stays where it was, with its
 * address, and focus returns to the tile. By pointer and by Shift+F10, for a
 * title in the library and for one still downloading.
 * Seed: Glass Meridian Rising (movie:900001) is downloading and leads the
 * Movies grid and Recently Added Movies.
 * UI-agnostic: tile names, menu items, the address, what window.open is
 * asked for. */
import { test, assert } from '../lib/runner.mjs';
import { movie, series } from '../lib/world.mjs';
import { bootWeb, waitRoute, clickOn, webKey, menuItems } from '../lib/web.mjs';

const ITEM = 'Open in new tab';
const RAIL = 'Recently Added Movies';
const menuUp = (page) => page.waitFor(() => [...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility() && x.querySelector('[role="menuitem"]')), { what: 'a context menu', timeout: 5000 });
const menuGone = (page) => page.waitFor(() => ![...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility()), { what: 'the menu closed', timeout: 5000 });
const scrollTop = (page) => page.eval(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility()).querySelector('main').scrollTop);
const focusName = (page) => page.eval(() => document.activeElement?.getAttribute('aria-label') || null);
const pages = async (page) => (await page.s.send('Page.getNavigationHistory')).entries.length;

/* the new tab itself is the browser's: record what the app asks it for */
async function recordOpen(page) {
  await page.eval(() => {
    window.__opened = [];
    window.open = (...a) => (window.__opened.push(a), null);
  });
  return () => page.eval(() => window.__opened);
}
const asked = (page, n) => page.waitFor((n) => window.__opened.length === n, { what: n + ' new tab(s) asked for', timeout: 5000 }, n);

/* keyboard focus on the shown page's tile whose name starts with `name` (on Home: in the rail called `rail`), then Shift+F10 */
async function menuByKey(page, name, rail = '') {
  await page.waitFor((name, rail) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const root = rail ? [...(route?.querySelectorAll('section[aria-label]') || [])].find((s) => s.getAttribute('aria-label') === rail) : route;
    const tile = [...(root?.querySelectorAll('[role="link"][aria-label]') || [])].find((e) => e.getAttribute('aria-label').split(',')[0] === name);
    tile?.focus();
    return !!tile && document.activeElement === tile;
  }, { what: 'focus on the tile ' + name, timeout: 10000 }, name, rail);
  await page.s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await menuUp(page);
  await page.waitFor(() => document.activeElement?.getAttribute('role') === 'menuitem', { what: 'focus in the menu', timeout: 5000 });
}

/* arrow down to the item called `label`, then Enter */
async function chooseByKey(page, label) {
  const items = await menuItems(page);
  const at = await page.eval(() => [...document.activeElement.closest('[role="menu"]').querySelectorAll('[role="menuitem"]')].filter((x) => x.checkVisibility()).indexOf(document.activeElement));
  for (let i = at; i < items.indexOf(label); i++) await webKey(page, 'ArrowDown');
  assert.equal(await page.eval(() => document.activeElement.textContent.replace(/\s+/g, ' ').trim()), label, 'the arrow keys reach it');
  await webKey(page, 'Enter');
}

test('web open in new tab: a Movies tile\'s menu asks for /movie/<id> in a new tab by right-click and by Shift+F10; the grid, its address and its scroll stay and focus returns to the tile', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 2);
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { h1: 'Movies' });
  const opened = await recordOpen(page);
  const want = ['/movie/' + m.Id, '_blank', 'noopener'];
  const depth = await pages(page);

  // pointer
  await clickOn(page, '[role="link"]', new RegExp('^' + m.Name + '$'), { button: 'right' });
  await menuUp(page);
  const items = await menuItems(page);
  assert.equal(items[items.indexOf('Open') + 1], ITEM, 'directly under Open: ' + JSON.stringify(items));
  const top = await scrollTop(page);
  await clickOn(page, '[role="menuitem"]', new RegExp('^' + ITEM + '$'), { scope: 'doc' });
  await asked(page, 1);
  assert.deepEqual(await opened(), [want], 'the title\'s URL, in a new tab');
  await menuGone(page);
  await waitRoute(page, 'movies', { h1: 'Movies', path: '/movies' });
  assert.equal(await scrollTop(page), top, 'the grid has not moved');

  // keyboard
  await menuByKey(page, m.Name);
  await chooseByKey(page, ITEM);
  await asked(page, 2);
  assert.deepEqual(await opened(), [want, want], 'asked again, once');
  await menuGone(page);
  await waitRoute(page, 'movies', { h1: 'Movies', path: '/movies' });
  await page.waitFor((name) => document.activeElement?.getAttribute('aria-label') === name, { what: 'focus back on the tile', timeout: 5000 }, m.Name);
  assert.equal(await pages(page), depth, 'no history entry was added');

  // nothing stays armed: Open, and a plain click, open the page here
  await menuByKey(page, m.Name);
  await chooseByKey(page, 'Open');
  await waitRoute(page, 'detail', { h1: m.Name, path: '/movie/' + m.Id });
  assert.equal((await opened()).length, 2, 'and no third tab');
});

test('web open in new tab: a title still downloading asks for its status page, from the Movies grid and from Home\'s Recently Added; a Recently Added title asks for its page', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const pend = ['/pending/' + encodeURIComponent('movie:900001'), '_blank', 'noopener'];
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { h1: 'Movies' });
  let opened = await recordOpen(page);

  await clickOn(page, '[role="link"][aria-label^="Glass Meridian Rising"]', /./, { button: 'right' });
  await menuUp(page);
  assert.deepEqual(await menuItems(page), ['Open', ITEM, 'Cancel download…']);
  await clickOn(page, '[role="menuitem"]', new RegExp('^' + ITEM + '$'), { scope: 'doc' });
  await asked(page, 1);
  assert.deepEqual(await opened(), [pend]);
  await menuGone(page);
  await waitRoute(page, 'movies', { h1: 'Movies', path: '/movies' });
  assert.equal(srv.requests({ origin: 'ml', method: 'DELETE', path: '/api/activity/' }).length, 0, 'nothing cancelled');

  // Home: the pending tile at the head of Recently Added Movies, by keyboard
  await bootWeb(t, { path: '/' });
  await waitRoute(page, 'home', { path: '/' });
  opened = await recordOpen(page);
  await menuByKey(page, 'Glass Meridian Rising', RAIL);
  await chooseByKey(page, ITEM);
  await asked(page, 1);
  assert.deepEqual(await opened(), [pend]);
  await menuGone(page);
  await page.waitFor(() => (document.activeElement?.getAttribute('aria-label') || '').startsWith('Glass Meridian Rising, '), { what: 'focus back on the pending tile', timeout: 5000 });

  // a Recently Added title: under "Go to movie"
  const name = await page.eval(() => {
    const sec = [...document.querySelectorAll('[data-route="home"] section[aria-label]')].find((s) => s.getAttribute('aria-label') === 'Recently Added Movies');
    return [...sec.querySelectorAll('[role="link"][aria-label]')].map((e) => e.getAttribute('aria-label')).find((n) => !n.includes(','));
  });
  const m = [...srv.world.items.values()].find((i) => i.Type === 'Movie' && i.Name === name);
  assert(m, 'a library movie in Recently Added Movies: ' + name);
  await menuByKey(page, name, RAIL);
  const items = await menuItems(page);
  assert.equal(items[items.indexOf('Go to movie') + 1], ITEM, 'directly under Go to movie: ' + JSON.stringify(items));
  await chooseByKey(page, ITEM);
  await asked(page, 2);
  assert.deepEqual((await opened())[1], ['/movie/' + m.Id, '_blank', 'noopener']);
  await menuGone(page);
  await waitRoute(page, 'home', { path: '/' });
  assert.equal(await focusName(page), name, 'focus is back on the tile');
});

test('web open in new tab: a middle click on the Home hero\'s Details asks for the title\'s page in a new tab; Home stays', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const nl = series(srv.world, 'Northern Line');
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
  const opened = await recordOpen(page);
  await clickOn(page, 'button', /^Details$/, { button: 'middle' });
  await asked(page, 1);
  assert.deepEqual(await opened(), [['/show/' + nl.Id, '_blank', 'noopener']]);
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
});
