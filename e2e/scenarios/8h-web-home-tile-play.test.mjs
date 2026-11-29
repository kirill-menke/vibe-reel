/* Desktop web client: Play straight from Home's Recently Added rails
 * (web/src/lib/tileplay.js, phone/src/screens/Home.svelte's `__WEB__` branch),
 * as from the Movies and Shows grids (8g-web-tile-play). A poster of a title
 * in the library shows a round Play button while the pointer is over it; a
 * click on it starts the title in the player (a movie resumes where it
 * stopped, a show plays its next episode), and closing the player returns to
 * Home where it was, on that tile. A click anywhere else on the poster still
 * opens the title's page. The same action leads the tile's menu, for the
 * keyboard. No button on a title still downloading, none on a show with
 * nothing left to watch.
 * Seed: movie 2 is 40 % in, Northern Line's S1E3 20 min in, Glass Meridian
 * Rising is downloading and leads Recently Added Movies.
 * UI-agnostic: the rails' names, tile and button names, menu items, the
 * address, the PlaybackInfo the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, movie, userData, setPlayed, TICKS } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, webState, webKey, menuItems } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const MOVIES = 'Recently Added Movies';
const SHOWS = 'Recently Added Shows';
const menuUp = (page) => page.waitFor(() => [...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility() && x.querySelector('[role="menuitem"]')), { what: 'a context menu', timeout: 5000 });
const playerUp = (page) => page.waitFor((sel) => document.querySelector(sel)?.checkVisibility(), { what: 'the player', timeout: 8000 }, PLAYER);
const playerGone = (page) => page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
const starts = (srv, id) => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === id);
const scrollTop = (page) => page.eval(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility()).querySelector('main').scrollTop);

/* the pointer over the tile called `name` (a pending one: "name, status") in the rail called `rail`,
 * scrolled into the window and at rest → its centre */
async function hoverTile(page, rail, name) {
  const at = await page.waitFor((rail, name) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const sec = [...(route?.querySelectorAll('section[aria-label]') || [])].find((s) => s.getAttribute('aria-label') === rail);
    const el = [...(sec?.querySelectorAll('[role="link"][aria-label]') || [])].find((e) => e.checkVisibility() && e.getAttribute('aria-label').split(',')[0] === name);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const b = el.getBoundingClientRect();
    const pos = Math.round(b.left) + ',' + Math.round(b.top);
    const prev = window.__e2eHoverAt;
    window.__e2eHoverAt = pos;
    return pos === prev ? { x: b.left + b.width / 2, y: b.top + b.height / 3 } : null;
  }, { what: 'the tile ' + name + ' in ' + rail, timeout: 10000, interval: 80 }, rail, name);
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
    // what a click at its centre reaches: the button itself, nothing drawn over it
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { label: b.getAttribute('aria-label'), x: r.left + r.width / 2, y: r.top + r.height / 2, tab: b.tabIndex, clear: !!hit && b.contains(hit) };
  }, { what: 'the Play button of ' + name, timeout, interval: 80 }, name).catch(() => null);
}

/* the button named `label` shows its spinner in place of the triangle */
const busy = (page, label, why) => page.waitFor((label) => {
  const x = [...document.querySelectorAll('button[aria-label]')].find((e) => e.getAttribute('aria-label') === label && e.checkVisibility());
  return !!x && getComputedStyle(x).opacity === '1' && getComputedStyle(x.querySelector('svg')).display === 'none' && getComputedStyle(x, '::after').animationName !== 'none';
}, { what: 'the button busy while ' + why, timeout: 3000, interval: 50 }, label);

/* keyboard focus on the tile called `name` in the rail called `rail`, then Shift+F10 */
async function menuByKey(page, rail, name) {
  await page.waitFor((rail, name) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const sec = [...(route?.querySelectorAll('section[aria-label]') || [])].find((s) => s.getAttribute('aria-label') === rail);
    const tile = [...(sec?.querySelectorAll('[role="link"][aria-label]') || [])].find((e) => e.getAttribute('aria-label').split(',')[0] === name);
    tile?.focus();
    return !!tile && document.activeElement === tile;
  }, { what: 'focus on the tile ' + name, timeout: 10000 }, rail, name);
  await page.s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await menuUp(page);
}

test('web home tile play: the Play button on a hovered Recently Added movie resumes it in the player; closing returns to Home where it was; the poster still opens the page', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = movie(w, 2);
  const pos = userData(w, 'alice', m).PlaybackPositionTicks;
  assert(pos > 30 * TICKS, 'movie 2 is in progress');
  await bootWeb(t, { path: '/' });
  await waitRoute(page, 'home');
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  // a movie in progress: Resume, from where it stopped
  await hoverTile(page, MOVIES, m.Name);
  let b = await playButton(page, m.Name);
  assert(b, 'a hovered Recently Added tile shows its Play button');
  assert.equal(b.label, 'Resume ' + m.Name, 'named for what it does to a movie in progress');
  assert.equal(b.tab, -1, 'no second Tab stop per tile');
  assert(b.clear, 'nothing covers the button');
  const top = await scrollTop(page);
  assert(top > 0, 'Home is scrolled down to the rail');
  await page.click(b.x, b.y);
  await playerUp(page);
  await until(() => starts(srv, m.Id).length === 1, 'PlaybackInfo for the movie', 8000);
  assert(Math.abs(starts(srv, m.Id)[0].body.StartTimeTicks - pos) < TICKS, 'from its position, not from 0');
  await webKey(page, 'Escape');
  await playerGone(page);
  let st = await webState(page);
  assert.equal(st.path, '/', 'Home, not the title\'s page');
  assert.equal(st.route, 'home');
  assert.equal(await scrollTop(page), top, 'Home is where it was');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('role') + ':' + document.activeElement?.getAttribute('aria-label')), 'link:' + m.Name, 'focus is back on the tile');

  // a movie without a position, further along the rail: Play, from the beginning
  const plain = w.list('Movie').slice(6, 14).find((x) => { const u = userData(w, 'alice', x); return !u.PlaybackPositionTicks && !u.Played; });
  assert(plain, 'a Recently Added movie nobody started');
  await hoverTile(page, MOVIES, plain.Name);
  b = await playButton(page, plain.Name);
  assert.equal(b?.label, 'Play ' + plain.Name);
  assert(b.clear, 'nothing covers the button of a tile in a scrolled rail');
  // the title's answer takes a while: the button shows that the click took
  srv.fault({ origin: 'jf', method: 'GET', path: new RegExp('^/Items/' + plain.Id + '$', 'i') }, { delay: 1500 }, 1);
  await page.click(b.x, b.y);
  await busy(page, b.label, 'the title loads');
  await playerUp(page);
  await until(() => starts(srv, plain.Id).length === 1, 'PlaybackInfo for the second movie', 8000);
  assert.equal(starts(srv, plain.Id)[0].body.StartTimeTicks, 0, 'from the beginning');
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).path, '/');

  // the title answers at once, the stream's own answer takes a while: still busy until the player is up, and a second click starts nothing more
  await hoverTile(page, MOVIES, plain.Name);
  b = await playButton(page, plain.Name);
  assert(b, 'the button again');
  srv.fault({ origin: 'jf', method: 'POST', path: new RegExp('^/Items/' + plain.Id + '/PlaybackInfo$', 'i') }, { delay: 1500 }, 1);
  await page.click(b.x, b.y);
  await busy(page, b.label, 'the stream is asked for');
  await page.click(b.x, b.y);
  await playerUp(page);
  assert.equal(starts(srv, plain.Id).length, 2, 'one more start, not two');
  await webKey(page, 'Escape');
  await playerGone(page);

  // anywhere else on the poster: the title's page, as before
  const at = await hoverTile(page, MOVIES, plain.Name);
  await page.click(at.x, at.y);
  await waitRoute(page, 'detail', { h1: plain.Name });
  assert.equal(starts(srv, plain.Id).length, 2, 'nothing started');
  hold.remove();
});

test('web home tile play: a Recently Added tile\'s menu starts with Resume or Play, and Enter on it plays (Shift+F10); a title still downloading has neither', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = movie(w, 2);
  await bootWeb(t, { path: '/' });
  await waitRoute(page, 'home');
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  await menuByKey(page, MOVIES, m.Name);
  assert.deepEqual(await menuItems(page), ['Resume', 'Mark as watched', 'Go to movie', 'Open in new tab']);
  await page.waitFor(() => document.activeElement?.getAttribute('role') === 'menuitem', { what: 'focus in the menu', timeout: 5000 });
  assert.equal(await page.eval(() => document.activeElement.textContent.replace(/\s+/g, ' ').trim()), 'Resume', 'the menu opens on it');
  await webKey(page, 'Enter');
  await playerUp(page);
  await until(() => starts(srv, m.Id).length === 1, 'PlaybackInfo for the movie', 8000);
  assert(starts(srv, m.Id)[0].body.StartTimeTicks > 0, 'resumed');
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).path, '/');

  // watched from the menu while its button exists: the button says Play, without the pointer leaving and coming back
  const m5 = movie(w, 5);
  await hoverTile(page, MOVIES, m5.Name);
  assert.equal((await playButton(page, m5.Name))?.label, 'Resume ' + m5.Name);
  await menuByKey(page, MOVIES, m5.Name);
  assert.deepEqual(await menuItems(page), ['Resume', 'Mark as watched', 'Go to movie', 'Open in new tab']);
  await page.waitFor(() => document.activeElement?.getAttribute('role') === 'menuitem', { what: 'focus in the menu', timeout: 5000 });
  await webKey(page, 'ArrowDown');
  await webKey(page, 'Enter');
  await page.waitFor((name) => {
    const labels = [...document.querySelectorAll('button[aria-label]')].map((e) => e.getAttribute('aria-label'));
    return labels.includes('Play ' + name) && !labels.includes('Resume ' + name);
  }, { what: 'the button renamed to Play ' + m5.Name, timeout: 8000 }, m5.Name);

  // the pending tile leads the rail: no button under the pointer, no Play in its menu
  await hoverTile(page, MOVIES, 'Glass Meridian Rising');
  assert.equal(await playButton(page, 'Glass Meridian Rising', { timeout: 600 }), null, 'a title still downloading has no Play button');
  await menuByKey(page, MOVIES, 'Glass Meridian Rising');
  assert.deepEqual(await menuItems(page), ['Open', 'Open in new tab', 'Cancel download…']);
  await webKey(page, 'Escape');
  hold.remove();
});

test('web home tile play: a Recently Added show\'s Play button plays its next episode; a show with nothing left to watch has none', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const e3 = ep(w, nl, 1, 3);
  const done = series(w, 'Restless Comet');
  for (let e = 1; e <= 12; e++) setPlayed(w, 'alice', ep(w, done, 1, e));
  await bootWeb(t, { path: '/' });
  await waitRoute(page, 'home');
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  await hoverTile(page, SHOWS, done.Name);
  assert.equal(await playButton(page, done.Name, { timeout: 600 }), null, 'a watched show has no Play button');
  await menuByKey(page, SHOWS, done.Name);
  assert.deepEqual(await menuItems(page), ['Mark as unwatched', 'Go to show', 'Open in new tab']);
  await webKey(page, 'Escape');

  await hoverTile(page, SHOWS, nl.Name);
  const b = await playButton(page, nl.Name);
  assert.equal(b?.label, 'Play ' + nl.Name);
  await page.click(b.x, b.y);
  await playerUp(page);
  await until(() => starts(srv, e3.Id).length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts(srv, e3.Id)[0].body.StartTimeTicks, 20 * 60 * TICKS, 'the next episode, from where it stopped');
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).path, '/', 'Home, not the show\'s page');
  hold.remove();
});
