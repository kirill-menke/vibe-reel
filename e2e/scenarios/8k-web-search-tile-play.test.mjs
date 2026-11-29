/* Desktop web client: Play straight from a library match in Search
 * (web/src/lib/tileplay.js, phone/src/screens/Search.svelte's `__WEB__`
 * branch), as from the Movies and Shows grids (8g-web-tile-play) and Home's
 * Recently Added rails (8h-web-home-tile-play). A match that is in the library
 * shows a round Play button while the pointer is over it; a click on it starts
 * the title in the player, and closing the player returns to the results:
 * same query, same place, focus on that tile. A click anywhere else on the
 * poster still opens the title's page. A title to add has no such button.
 * These tiles have no menu, so the button is the Tab stop after its tile:
 * Enter on it plays, and the arrow keys move on through the grid from it.
 * Seed: "harbor" matches library movies (Paper Harbor is in progress) and the
 * titles to add Harbor Lights and Harbor Nights.
 * UI-agnostic: tile and button names, the address, focus, the PlaybackInfo
 * the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { userData, TICKS } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, webState, webKey } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const PATH = '/search?q=harbor';
const playerUp = (page) => page.waitFor((sel) => document.querySelector(sel)?.checkVisibility(), { what: 'the player', timeout: 8000 }, PLAYER);
const playerGone = (page) => page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
const starts = (srv, id) => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === id);
const scrollTop = (page) => page.eval(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility()).querySelector('main').scrollTop);
const focused = (page) => page.eval(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName.toLowerCase());

/* the results for "harbor", the titles to add included */
async function results(t) {
  await bootWeb(t, { path: PATH });
  await waitRoute(t.page, 'search', { h1: false });
  await t.page.waitFor(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return /Paper Harbor/.test(route?.textContent || '') && /Harbor Lights/.test(route?.textContent || '');
  }, { what: 'the results for "harbor"', timeout: 10000 });
}

/* the pointer over the result called `name`, scrolled into the window and at rest → a point on its poster */
async function hoverTile(page, name) {
  const at = await page.waitFor((name) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const el = [...(route?.querySelectorAll('[tabindex][aria-label]') || [])].find((e) => e.checkVisibility() && e.getAttribute('aria-label') === name);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    const pos = Math.round(b.left) + ',' + Math.round(b.top);
    const prev = window.__e2eHoverAt;
    window.__e2eHoverAt = pos;
    return pos === prev ? { x: b.left + b.width / 2, y: b.top + b.height / 3 } : null;
  }, { what: 'the result ' + name, timeout: 10000, interval: 80 }, name);
  await page.eval(() => delete window.__e2eHoverAt);
  await page.move(at.x, at.y);
  await page.frames(2);
  return at;
}

/* the Play / Resume button of the title called `name`, once it can be clicked → { label, x, y, … }; null when it has none */
function playButton(page, name, { timeout = 3000 } = {}) {
  return page.waitFor((name) => {
    const b = [...document.querySelectorAll('button[aria-label]')].find((x) => /^(Play|Resume) /.test(x.getAttribute('aria-label')) && x.getAttribute('aria-label').replace(/^\w+ /, '') === name && x.checkVisibility());
    if (!b || getComputedStyle(b).opacity !== '1' || getComputedStyle(b).pointerEvents === 'none') return null;
    const r = b.getBoundingClientRect();
    // what a click at its centre reaches: the button itself, nothing drawn over it
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { label: b.getAttribute('aria-label'), tip: b.title, x: r.left + r.width / 2, y: r.top + r.height / 2, tab: b.tabIndex, clear: !!hit && b.contains(hit) };
  }, { what: 'the Play button of ' + name, timeout, interval: 80 }, name).catch(() => null);
}

/* keyboard focus on the result called `name` */
const focusTile = (page, name) => page.waitFor((name) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const tile = [...(route?.querySelectorAll('[tabindex][aria-label]') || [])].find((e) => e.getAttribute('aria-label') === name);
  tile?.focus();
  return !!tile && document.activeElement === tile;
}, { what: 'focus on the result ' + name, timeout: 10000 }, name);

test('web search tile play: the Play button on a hovered library match resumes it in the player; closing returns to the results where they were; the poster still opens the page; a title to add has no Play', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = w.byName('Movie', 'Paper Harbor');
  const pos = userData(w, 'alice', m).PlaybackPositionTicks;
  assert(pos > 30 * TICKS, 'Paper Harbor is in progress');
  await results(t);
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  await hoverTile(page, m.Name);
  const b = await playButton(page, m.Name);
  assert(b, 'a hovered library match shows its Play button');
  assert.equal(b.label, 'Resume ' + m.Name, 'named for what it does to a movie in progress');
  assert(b.clear, 'nothing covers the button');
  const top = await scrollTop(page);
  // the pointer on the button itself: its name is the tooltip
  await page.move(b.x, b.y);
  await page.frames(2);
  assert.equal((await playButton(page, m.Name))?.tip, b.label, 'the tooltip says what a click does');
  await page.click(b.x, b.y);
  await playerUp(page);
  await until(() => starts(srv, m.Id).length === 1, 'PlaybackInfo for the movie', 8000);
  assert(Math.abs(starts(srv, m.Id)[0].body.StartTimeTicks - pos) < TICKS, 'from its position, not from 0');
  await webKey(page, 'Escape');
  await playerGone(page);
  const st = await webState(page);
  assert.equal(st.route, 'search', 'the results, not the title\'s page');
  assert.equal(await page.eval(() => location.pathname + location.search), PATH, 'the same query in the address');
  assert.equal(await page.eval(() => document.querySelector('input[type="search"]').value), 'harbor', 'and in the field');
  assert.equal(await scrollTop(page), top, 'the results are where they were');
  assert.equal(await focused(page), m.Name, 'focus is back on the tile');

  // a title to add: its "+" only
  await hoverTile(page, 'Harbor Lights');
  assert.equal(await playButton(page, 'Harbor Lights', { timeout: 600 }), null, 'a title that is not in the library has no Play button');

  // anywhere else on the poster: the title's page, as before
  const at = await hoverTile(page, m.Name);
  await page.click(at.x, at.y);
  await waitRoute(page, 'detail', { h1: m.Name });
  assert.equal(starts(srv, m.Id).length, 1, 'nothing more started');
  hold.remove();
});

test('web search tile play: Tab from a library match reaches its Play button, the arrow keys move on from it, and Enter on it plays', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = w.byName('Movie', 'Paper Harbor');
  await results(t);
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  await focusTile(page, m.Name);
  await webKey(page, 'Tab');
  assert.equal(await focused(page), 'Resume ' + m.Name, 'the next Tab stop is the tile\'s Play button');
  const b = await playButton(page, m.Name);
  assert(b, 'the focused button shows');
  assert.equal(b.tab, 0);
  assert(await page.eval(() => getComputedStyle(document.activeElement).outlineStyle !== 'none' && parseFloat(getComputedStyle(document.activeElement).outlineWidth) >= 2), 'with the focus ring');

  // the arrow keys go on through the grid from the button
  await webKey(page, 'ArrowRight');
  const next = await focused(page);
  assert(next && next !== 'Resume ' + m.Name && next !== m.Name && !/^(Play|Resume) /.test(next), 'ArrowRight moved to the next tile: ' + next);
  await webKey(page, 'ArrowLeft');
  assert.equal(await focused(page), m.Name, 'ArrowLeft came back to the tile');

  await webKey(page, 'Tab');
  await webKey(page, 'Enter');
  await playerUp(page);
  await until(() => starts(srv, m.Id).length === 1, 'PlaybackInfo for the movie', 8000);
  await webKey(page, 'Escape');
  await playerGone(page);
  assert.equal((await webState(page)).route, 'search', 'the results, not the title\'s page');
  assert.equal(await focused(page), m.Name, 'focus is back on the tile');
  assert.equal(starts(srv, m.Id).length, 1, 'one start');
  hold.remove();
});
