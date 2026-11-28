/* Desktop web client: the player's Episodes list. While an episode plays, the
 * bar has an Episodes button before Next episode; it or the key E opens the
 * playing episode's season as a popover ("Season 1": number · title, runtime,
 * Now playing, Watched). A row switches episode without leaving the player,
 * by keyboard and by pointer; a movie has no such button. The heading of a
 * show with several seasons is a button: it lists the seasons, and one picked
 * there is listed in the same popover.
 *
 * The fake has no transcoder, so its HLS remux never plays and the player
 * would stay on its loading card with the bar inert: the page's fetch is
 * wrapped to turn every PlaybackInfo answer into a direct play of the fake's
 * progressive MP4 (`directPlay`), which Chromium plays.
 * UI-agnostic: accessible names, the rows' text, the PlaybackInfo the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, userData } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn, webKey } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const starts = (srv, id) => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === id);

const directPlay = (page) => page.eval(() => {
  const f = window.fetch;
  window.fetch = async (u, o) => {
    const r = await f(u, o);
    if (!/PlaybackInfo/.test(String((u && u.url) || u))) return r;
    const j = await r.json();
    for (const s of j.MediaSources || []) {
      s.Container = 'mp4';
      s.SupportsDirectPlay = true;
      delete s.TranscodingUrl;
    }
    return new Response(JSON.stringify(j), { status: 200, headers: { 'content-type': 'application/json' } });
  };
});
/* the picture is running under the title `line` (the top bar's second line), no card over it */
const playing = (page, line) => page.waitFor((sel, line) => {
  const p = document.querySelector(sel);
  const v = p?.querySelector('video');
  return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !p.querySelector('.vr-pload--show') && p.querySelector('.player__ep')?.textContent.trim() === line;
}, { what: 'playing ' + line, timeout: 20000 }, PLAYER, line);
const panelRows = (page) => page.eval(() => {
  const d = [...document.querySelectorAll('[role="dialog"][aria-label="Episodes"]')].find((x) => x.checkVisibility());
  return d ? { head: d.querySelector('h2')?.textContent.trim(), rows: [...d.querySelectorAll('button.option')].map((o) => o.innerText.replace(/\s+/g, ' ').trim()), current: d.querySelector('[aria-current="true"]')?.innerText.replace(/\s+/g, ' ').trim() || null } : null;
});
const panelUp = (page) => page.waitFor(() => {
  const d = [...document.querySelectorAll('[role="dialog"][aria-label="Episodes"]')].find((x) => x.checkVisibility());
  return !!d && d.querySelectorAll('button.option').length > 0 && d.contains(document.activeElement) && document.activeElement.getAttribute('aria-current') === 'true';
}, { what: 'the Episodes list, focus on the playing row', timeout: 8000 });
const panelGone = (page) => page.waitFor(() => ![...document.querySelectorAll('[role="dialog"][aria-label="Episodes"]')].some((x) => x.checkVisibility()), { what: 'the Episodes list closed', timeout: 5000 });

/* Northern Line's page → Resume: S1E3 (20 min in) plays */
async function playE3(t) {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const eps = [1, 2, 3, 4].map((n) => ep(w, nl, 1, n));
  assert(userData(w, 'alice', eps[0]).Played && userData(w, 'alice', eps[1]).Played && userData(w, 'alice', eps[2]).PlaybackPositionTicks > 0, 'S1: E1 and E2 watched, E3 in progress');
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await directPlay(page);
  await clickOn(page, '.btn--primary', /^Resume/);
  await playing(page, 'S1 · E3 · ' + eps[2].Name);
  return eps;
}

test('web episodes: E opens the playing episode\'s season on its row; ArrowDown and Enter switch to the next one in the player; Esc on a second opening only closes', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const [e1, e2, e3, e4] = await playE3(t);

  await webKey(page, 'e');
  await panelUp(page);
  const p = await panelRows(page);
  assert.equal(p.head, 'Season 1', 'headed by the season it lists');
  assert.equal(p.rows.length, 8, 'every episode of the season: ' + JSON.stringify(p.rows));
  assert.match(p.rows[0], new RegExp('^1 · ' + e1.Name + ' Watched \\d+m$'), 'a watched row: number, title, Watched, runtime');
  assert.match(p.rows[1], new RegExp('^2 · ' + e2.Name + ' Watched \\d+m$'));
  assert.match(p.rows[2], new RegExp('^3 · ' + e3.Name + ' Now playing \\d+m$'), 'the playing row says so');
  assert.match(p.rows[3], new RegExp('^4 · ' + e4.Name + ' \\d+m$'), 'an unwatched row has no caption');
  assert.equal(p.current, p.rows[2], 'the playing row is the current one');
  assert.equal(await page.eval(() => document.querySelector('button[aria-label="Episodes"]').getAttribute('aria-expanded')), 'true', 'the button says the list is open');

  await webKey(page, 'ArrowDown');
  await webKey(page, 'Enter');
  await until(() => starts(srv, e4.Id).length === 1, 'PlaybackInfo for S1E4', 8000);
  assert.equal(starts(srv, e4.Id)[0].body.StartTimeTicks, 0, 'an episode not started yet plays from the beginning');
  await playing(page, 'S1 · E4 · ' + e4.Name);
  await panelGone(page);
  assert(srv.requests({ origin: 'jf' }).some((e) => /\/Sessions\/Playing\/Stopped$/i.test(e.path)), 'the episode left was reported stopped');

  // again: the list now names E4; Esc closes it and the player stays
  await webKey(page, 'e');
  await panelUp(page);
  assert.match((await panelRows(page)).current, new RegExp('^4 · ' + e4.Name + ' Now playing'), 'the list follows the episode that plays');
  await webKey(page, 'Escape');
  await panelGone(page);
  assert.equal(await page.eval((sel) => !!document.querySelector(sel)?.checkVisibility(), PLAYER), true, 'the player is still up');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-label')), 'Video player', 'focus is back on the player');
  await webKey(page, 'Escape');
});

test('web episodes: the Episodes button sits before Next episode; a click opens the list, a click on an earlier row plays that episode, a click on the playing row only closes', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const [, e2, e3] = await playE3(t);
  await webKey(page, 'k');   // paused: the bar stays up for the pointer

  const order = await page.eval((sel) => [...document.querySelectorAll(sel + ' .wplayer__row button')].filter((b) => b.checkVisibility()).map((b) => b.getAttribute('aria-label') || b.textContent.replace(/\s+/g, ' ').trim()), PLAYER);
  assert.equal(order.indexOf('Episodes') + 1, order.indexOf('Next episode'), 'Episodes directly before Next episode: ' + JSON.stringify(order));

  await clickOn(page, 'button', /^Episodes$/, { scope: 'doc' });
  await panelUp(page);
  // the playing row: closes, nothing starts
  await clickOn(page, '[role="dialog"][aria-label="Episodes"] button.option', /Now playing/, { scope: 'doc' });
  await panelGone(page);
  assert.equal(starts(srv, e3.Id).length, 1, 'the playing episode was not started again');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-label')), 'Episodes', 'focus is back on the button');

  await clickOn(page, 'button', /^Episodes$/, { scope: 'doc' });
  await panelUp(page);
  await clickOn(page, '[role="dialog"][aria-label="Episodes"] button.option', new RegExp('^2 · ' + e2.Name), { scope: 'doc' });
  await until(() => starts(srv, e2.Id).length === 1, 'PlaybackInfo for S1E2', 8000);
  await playing(page, 'S1 · E2 · ' + e2.Name);
  await panelGone(page);
  await webKey(page, 'Escape');
});

test('web episodes: the heading lists the show\'s seasons; by keyboard Season 2 is picked and its first episode played, by pointer Season 3 and a row of it', { app: 'web', timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  await playE3(t);
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const s2e1 = ep(w, nl, 2, 1);
  const s3e2 = ep(w, nl, 3, 2);
  const DIALOG = '[role="dialog"][aria-label="Episodes"]';
  const seasons = () => page.eval((sel) => [...document.querySelectorAll(sel + ' [role="radiogroup"][aria-label="Season"] [role="radio"]')].map((o) => (o.getAttribute('aria-checked') === 'true' ? '✓ ' : '') + o.innerText.replace(/\s+/g, ' ').trim()), DIALOG);
  const focusText = () => page.eval(() => document.activeElement?.innerText.replace(/\s+/g, ' ').trim());
  const listed = (head, n) => page.waitFor((sel, head, n) => {
    const d = document.querySelector(sel);
    return d?.querySelector('h2')?.textContent.trim() === head && d.querySelectorAll('button.option:not([role="radio"])').length === n;
  }, { what: head + ' listed with ' + n + ' episodes', timeout: 8000 }, DIALOG, head, n);

  // keyboard: Home, ↑ onto the heading, Enter opens the seasons on the ticked one
  await webKey(page, 'e');
  await panelUp(page);
  await webKey(page, 'Home');
  await webKey(page, 'ArrowUp');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-expanded')), 'false', 'ArrowUp on the first row reaches the heading button');
  assert.equal(await focusText(), 'Season 1');
  await webKey(page, 'Enter');
  await page.waitFor((sel) => document.querySelectorAll(sel + ' [role="radio"]').length === 3, { what: 'the seasons', timeout: 5000 }, DIALOG);
  assert.deepEqual(await seasons(), ['✓ Season 1 Now playing', 'Season 2', 'Season 3'], 'the listed season is ticked, the playing one named');
  assert.equal(await focusText(), 'Season 1 Now playing', 'focus on the ticked season');
  await webKey(page, 'ArrowDown');
  await webKey(page, 'Enter');
  await listed('Season 2', 8);
  await page.waitFor((name) => document.activeElement?.innerText.replace(/\s+/g, ' ').trim().startsWith('1 · ' + name), { what: 'focus on the first episode of Season 2', timeout: 5000 }, s2e1.Name);
  assert.equal((await panelRows(page)).current, null, 'no row of another season is the playing one');
  await webKey(page, 'Enter');
  await until(() => starts(srv, s2e1.Id).length === 1, 'PlaybackInfo for S2E1', 8000);
  await playing(page, 'S2 · E1 · ' + s2e1.Name);
  await panelGone(page);

  // pointer: the list now opens on Season 2; the heading, Season 3, its second row
  await webKey(page, 'e');
  await panelUp(page);
  assert.equal((await panelRows(page)).head, 'Season 2', 'the list follows the season that plays');
  await clickOn(page, DIALOG + ' h2 button', /^Season 2$/, { scope: 'doc' });
  await page.waitFor((sel) => document.querySelectorAll(sel + ' [role="radio"]').length === 3, { what: 'the seasons', timeout: 5000 }, DIALOG);
  assert.deepEqual(await seasons(), ['Season 1', '✓ Season 2 Now playing', 'Season 3']);
  await clickOn(page, DIALOG + ' [role="radio"]', /^Season 3$/, { scope: 'doc' });
  await listed('Season 3', 6);
  await clickOn(page, DIALOG + ' button.option', new RegExp('^2 · ' + s3e2.Name), { scope: 'doc' });
  await until(() => starts(srv, s3e2.Id).length === 1, 'PlaybackInfo for S3E2', 8000);
  await playing(page, 'S3 · E2 · ' + s3e2.Name);
  await panelGone(page);
  await webKey(page, 'Escape');
});

test('web episodes: a movie\'s player has no Episodes button and E does nothing', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = [...srv.world.items.values()].find((i) => i.Type === 'Movie');
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  await directPlay(page);
  await clickOn(page, '.btn--primary', /^(Play|Resume)/);
  await playing(page, m.Name);
  await webKey(page, 'k');
  assert.equal(await page.eval((sel) => !!document.querySelector(sel + ' button[aria-label="Episodes"]'), PLAYER), false, 'no Episodes button');
  await webKey(page, 'e');
  assert.equal(await page.eval(() => !!document.querySelector('[role="dialog"][aria-label="Episodes"]')), false, 'E opens nothing');
  await webKey(page, 'Escape');
});
