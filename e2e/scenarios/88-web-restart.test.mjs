/* Desktop web client: starting the current episode over from a show's page.
 * The action row holds Resume, Trailer, the watched pill and "Restart S1 · E3"
 * (phone/src/screens/SeriesDetail.svelte `actions`, the web branch): it names
 * the episode Resume would continue and plays it from 0, by pointer and by
 * keyboard. Any episode in progress also has "Play from beginning" in its
 * row's menu (the row's ⋯, Shift+F10 on the row).
 * UI-agnostic: button names, menu items, the PlaybackInfo the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, userData } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn, webKey, menuItems } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const menuUp = (page) => page.waitFor(() => [...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility() && x.querySelector('[role="menuitem"]')), { what: 'a context menu', timeout: 5000 });
const playerUp = (page) => page.waitFor((sel) => document.querySelector(sel)?.checkVisibility(), { what: 'the player', timeout: 8000 }, PLAYER);
const playerGone = (page) => page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
const starts = (srv, id) => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === id);

/* the show's page with S1E3 in progress (20 min in), its rows up → the episode.
 * Waits for the episode's own row: the hero's Resume line names the episode
 * first, and on a busy machine the rows came later (a Shift+F10 run found none). */
async function openShow(t) {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const e3 = ep(w, nl, 1, 3);
  assert(userData(w, 'alice', e3).PlaybackPositionTicks > 0, 'S1E3 is in progress');
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await page.waitFor((name) => [...([...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.querySelectorAll('.episode__title') || [])].some((e) => e.textContent.trim() === name), { what: 'the episode rows', timeout: 8000 }, e3.Name);
  return e3;
}

const actionRow = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return [...route.querySelectorAll('.actions button')].filter((b) => b.checkVisibility()).map((b) => b.textContent.replace(/\s+/g, ' ').trim());
});

test('web restart: a show\'s action row names the episode to start over; a click plays it from the beginning', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const e3 = await openShow(t);
  assert.deepEqual(await actionRow(page), ['Trailer', 'Mark as watched', 'Restart S1 · E3'], 'beside Resume: Trailer, the watched pill and the restart that names its episode');

  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  await clickOn(page, '.actions button', /^Restart S1 · E3$/);
  await playerUp(page);
  await until(() => starts(srv, e3.Id).length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts(srv, e3.Id)[0].body.StartTimeTicks, 0, 'from the beginning, not from 20 min');
  await webKey(page, 'Escape');
  await playerGone(page);
  hold.remove();
});

test('web restart: Enter on the focused Restart pill plays the episode from the beginning', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const e3 = await openShow(t);
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  await page.eval(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    [...route.querySelectorAll('.actions button')].find((b) => /^Restart S1 · E3$/.test(b.textContent.replace(/\s+/g, ' ').trim())).focus();
  });
  await webKey(page, 'Enter');
  await playerUp(page);
  await until(() => starts(srv, e3.Id).length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts(srv, e3.Id)[0].body.StartTimeTicks, 0, 'from the beginning, not from 20 min');
  await webKey(page, 'Escape');
  await playerGone(page);
  hold.remove();
});

test('web restart: the ⋯ of the episode in progress plays it from the beginning', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const e3 = await openShow(t);

  // the fake has no transcoder: hold the segments, the player stays on its loading card
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  // pointer: the row's ⋯
  await clickOn(page, 'button', new RegExp('^More actions for ' + e3.Name + '$'));
  await menuUp(page);
  assert.deepEqual((await menuItems(page)).slice(0, 2), ['Resume', 'Play from beginning'], 'an episode in progress offers both');
  await clickOn(page, '[role="menuitem"]', /^Play from beginning$/, { scope: 'doc' });
  await playerUp(page);
  await until(() => starts(srv, e3.Id).length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts(srv, e3.Id)[0].body.StartTimeTicks, 0, 'from the beginning, not from 20 min');
  await webKey(page, 'Escape');
  await playerGone(page);
  hold.remove();
});

test('web restart: Shift+F10 on the episode in progress opens its menu; ArrowDown and Enter play it from the beginning', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const e3 = await openShow(t);
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  await page.eval((name) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    [...route.querySelectorAll('.episode')].find((r) => r.querySelector('.episode__title')?.textContent.trim() === name).focus();
  }, e3.Name);
  await page.s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 });
  await menuUp(page);
  await page.waitFor(() => document.activeElement?.getAttribute('role') === 'menuitem', { what: 'focus in the menu', timeout: 5000 });
  const first = await page.eval(() => document.activeElement.textContent.replace(/\s+/g, ' ').trim());
  assert.equal(first, 'Resume', 'the menu opens on its first item');
  await webKey(page, 'ArrowDown');
  await webKey(page, 'Enter');
  await playerUp(page);
  await until(() => starts(srv, e3.Id).length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts(srv, e3.Id)[0].body.StartTimeTicks, 0, 'from the beginning, not from 20 min');
  await webKey(page, 'Escape');
  await playerGone(page);
  hold.remove();
});
