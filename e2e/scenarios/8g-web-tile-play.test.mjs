/* Desktop web client: Play straight from the Movies and Shows grids
 * (web/src/lib/tileplay.js, phone/src/screens/Library.svelte's `__WEB__` branch).
 * A tile of a title in the library shows a round Play button on its poster
 * while the pointer is over it; a click on it starts the title in the player
 * (a movie resumes where it stopped, a show plays its next episode), and
 * closing the player leaves the grid where it was. A click anywhere else on
 * the tile still opens the title's page. The same action leads the tile's
 * menu, for the keyboard. No button on a title still downloading, none on a
 * show with nothing left to watch.
 * Seed: movie 2 is 40 % in, Northern Line's S1E3 20 min in, Glass Meridian
 * Rising is downloading.
 * UI-agnostic: tile and button names, menu items, the address, the
 * PlaybackInfo the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, movie, userData, setPlayed, TICKS } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, webState, clickOn, webKey, menuItems } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const menuUp = (page) => page.waitFor(() => [...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility() && x.querySelector('[role="menuitem"]')), { what: 'a context menu', timeout: 5000 });
const playerUp = (page) => page.waitFor((sel) => document.querySelector(sel)?.checkVisibility(), { what: 'the player', timeout: 8000 }, PLAYER);
const playerGone = (page) => page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
const starts = (srv, id) => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === id);
const scrollTop = (page) => page.eval(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility()).querySelector('main').scrollTop);

/* the pointer over the grid tile called `name` (scrolled to the middle of the window, at rest) → its centre */
async function hoverTile(page, name) {
  const at = await page.waitFor((name) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const el = [...(route?.querySelectorAll('[role="link"][aria-label]') || [])].find((e) => e.checkVisibility() && e.getAttribute('aria-label').split(',')[0] === name);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    const pos = Math.round(b.left) + ',' + Math.round(b.top);
    const prev = window.__e2eHoverAt;
    window.__e2eHoverAt = pos;
    return pos === prev ? { x: b.left + b.width / 2, y: b.top + b.height / 3 } : null;
  }, { what: 'the tile ' + name, timeout: 10000, interval: 80 }, name);
  await page.eval(() => delete window.__e2eHoverAt);
  await page.move(at.x, at.y);
  await page.frames(2);
  return at;
}

/* the Play / Resume button the hovered tile shows, once it can be clicked → { label, x, y }; null when it has none */
function playButton(page, name, { timeout = 3000 } = {}) {
  return page.waitFor((name) => {
    const b = [...document.querySelectorAll('button[aria-label]')].find((x) => /^(Play|Resume) /.test(x.getAttribute('aria-label')) && x.getAttribute('aria-label').replace(/^\w+ /, '') === name && x.checkVisibility());
    if (!b || getComputedStyle(b).opacity !== '1' || getComputedStyle(b).pointerEvents === 'none') return null;
    const r = b.getBoundingClientRect();
    return { label: b.getAttribute('aria-label'), x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, tab: b.tabIndex };
  }, { what: 'the Play button of ' + name, timeout, interval: 80 }, name).catch(() => null);
}

test('web tile play: the Play button on a hovered movie poster resumes it in the player; closing returns to the grid where it was; the poster still opens the page', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = movie(w, 2);
  const pos = userData(w, 'alice', m).PlaybackPositionTicks;
  assert(pos > 30 * TICKS, 'movie 2 is in progress');
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies');
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  // a movie in progress: Resume, from where it stopped
  await hoverTile(page, m.Name);
  let b = await playButton(page, m.Name);
  assert(b, 'a hovered library tile shows its Play button');
  assert.equal(b.label, 'Resume ' + m.Name, 'named for what it does to a movie in progress');
  assert.equal(b.tab, -1, 'no second Tab stop per tile');
  await page.click(b.x, b.y);
  await playerUp(page);
  await until(() => starts(srv, m.Id).length === 1, 'PlaybackInfo for the movie', 8000);
  assert(Math.abs(starts(srv, m.Id)[0].body.StartTimeTicks - pos) < TICKS, 'from its position, not from 0');
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).path, '/movies', 'the grid, not the title\'s page');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-label')), m.Name, 'focus is back on the tile, where the arrow keys work');
  // closed before a frame showed (the stream hangs): the place in the movie is kept
  await until(() => srv.world.sessions.some((s) => s.kind === 'stopped' && s.body.ItemId === m.Id), 'the Stopped report', 5000);
  assert(Math.abs(userData(w, 'alice', m).PlaybackPositionTicks - pos) < TICKS, 'a Resume closed at once does not lose the resume point');

  // a movie further down: the grid keeps its scroll position through the player
  const far = await page.eval(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return [...route.querySelectorAll('[role="link"][aria-label]')].filter((e) => !e.querySelector('[role="progressbar"]'))[20]?.getAttribute('aria-label');
  });
  const fm = movie(w, far);
  const fpos = userData(w, 'alice', fm);
  assert(!fpos.PlaybackPositionTicks, 'the 21st plain tile has no position');
  await hoverTile(page, far);
  b = await playButton(page, far);
  assert.equal(b?.label, 'Play ' + far);
  const top = await scrollTop(page);
  assert(top > 0, 'the grid is scrolled');
  await page.click(b.x, b.y);
  await playerUp(page);
  await until(() => starts(srv, fm.Id).length === 1, 'PlaybackInfo for the second movie', 8000);
  assert.equal(starts(srv, fm.Id)[0].body.StartTimeTicks, 0, 'from the beginning');
  await webKey(page, 'Escape');
  await playerGone(page);
  const st = await webState(page);
  assert.equal(st.path, '/movies');
  assert.equal(st.route, 'movies');
  assert.equal(await scrollTop(page), top, 'the grid is where it was');

  // anywhere else on the poster: the title's page, as before
  const at = await hoverTile(page, far);
  await page.click(at.x, at.y);
  await waitRoute(page, 'detail', { h1: far });
  assert.equal(starts(srv, fm.Id).length, 1, 'nothing started');
  hold.remove();
});

test('web tile play: the tile\'s menu starts with Resume or Play, and Enter on it plays (Shift+F10); a title still downloading has neither', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = movie(w, 2);
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies');
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  await page.waitFor((name) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const tile = [...(route?.querySelectorAll('[role="link"][aria-label]') || [])].find((e) => e.getAttribute('aria-label') === name);
    tile?.focus();
    return !!tile && document.activeElement === tile;
  }, { what: 'focus on the tile ' + m.Name, timeout: 10000 }, m.Name);
  await page.s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await menuUp(page);
  assert.deepEqual(await menuItems(page), ['Resume', 'Open', 'Open in new tab', 'Mark as watched']);
  await page.waitFor(() => document.activeElement?.getAttribute('role') === 'menuitem', { what: 'focus in the menu', timeout: 5000 });
  assert.equal(await page.eval(() => document.activeElement.textContent.replace(/\s+/g, ' ').trim()), 'Resume', 'the menu opens on it');
  await webKey(page, 'Enter');
  await playerUp(page);
  await until(() => starts(srv, m.Id).length === 1, 'PlaybackInfo for the movie', 8000);
  assert(starts(srv, m.Id)[0].body.StartTimeTicks > 0, 'resumed');
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).path, '/movies');

  // the pending tile leads the grid: no button under the pointer, no Play in its menu
  await hoverTile(page, 'Glass Meridian Rising');
  assert.equal(await playButton(page, 'Glass Meridian Rising', { timeout: 600 }), null, 'a title still downloading has no Play button');
  await clickOn(page, '[role="link"][aria-label^="Glass Meridian Rising"]', /./, { button: 'right' });
  await menuUp(page);
  assert.deepEqual(await menuItems(page), ['Open', 'Open in new tab', 'Cancel download…']);
  await webKey(page, 'Escape');
  hold.remove();
});

test('web tile play: a show\'s Play button plays its next episode; a show with nothing left to watch has none', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const e3 = ep(w, nl, 1, 3);
  const done = series(w, 'Restless Comet');
  for (let e = 1; e <= 12; e++) setPlayed(w, 'alice', ep(w, done, 1, e));
  await bootWeb(t, { path: '/shows' });
  await waitRoute(page, 'shows');
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  await hoverTile(page, done.Name);
  assert.equal(await playButton(page, done.Name, { timeout: 600 }), null, 'a watched show has no Play button');
  await clickOn(page, '[role="link"][aria-label="' + done.Name + '"]', /./, { button: 'right' });
  await menuUp(page);
  assert.deepEqual(await menuItems(page), ['Open', 'Open in new tab', 'Mark as unwatched']);
  await webKey(page, 'Escape');

  await hoverTile(page, nl.Name);
  const b = await playButton(page, nl.Name);
  assert.equal(b?.label, 'Play ' + nl.Name);
  await page.click(b.x, b.y);
  await playerUp(page);
  await until(() => starts(srv, e3.Id).length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts(srv, e3.Id)[0].body.StartTimeTicks, 20 * 60 * TICKS, 'the next episode, from where it stopped');
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).path, '/shows', 'the grid, not the show\'s page');
  hold.remove();
});
