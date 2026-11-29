/* Desktop web client: the browser tab says when a requested title is ready
 * (web/src/lib/urlsync.svelte.js readyTitle, web/src/App.svelte's polling).
 * Someone who asked for a title waits in another tab; the tab strip is the
 * one place the app is still visible there. With a download in flight, or
 * a title asked for a moment ago whose download has not shown yet, the
 * activity poll goes on while the tab is in the background, at the slow
 * rate; once the title is in Jellyfin the tab reads "Ready: <title> ·
 * VibeReel" until the tab is looked at, then names the page again (the
 * bell goes on counting the landing). With nothing in flight a background
 * tab asks for nothing.
 * "Hidden" is a real visibilitychange (the window minimised, lib/phone.mjs
 * setHidden); the desktop page's focus emulation keeps a page 'visible', so
 * it is off while the tab is hidden.
 * UI-agnostic: document.title, the bell's aria-label, requests. */
import { test, assert } from '../lib/runner.mjs';
import { addPending, landImport } from '../lib/world.mjs';
import { sleep } from '../lib/page.mjs';
import { until } from '../lib/player.mjs';
import { setHidden } from '../lib/phone.mjs';
import { bootWeb, waitRoute, clickOn, dialogUp } from '../lib/web.mjs';

const BELL_BTN = 'button[aria-label^="Notifications"]';
const activityGets = (srv) => srv.requests({ origin: 'ml', path: '/api/activity' }).filter((e) => e.status === 200).length;
const title = (page) => page.eval(() => document.title);
const hide = async (page, hidden) => {
  if (hidden) await page.s.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await setHidden(page, hidden);
  if (!hidden) await page.s.send('Emulation.setFocusEmulationEnabled', { enabled: true });
};

test('web ready tab: a download that lands while the tab is in the background renames the tab "Ready: <title>"; looking at the tab gives the page its name back and the bell counts the landing', { app: 'web', timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const grab = w.ml.activity.find((a) => a.id === 'q-movie-900001');
  assert(grab && grab.status === 'downloading', 'the seed has a movie downloading');

  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { path: '/movies' });
  // the baseline snapshot needs one activity answer before the grab leaves
  await page.waitFor(() => Object.values(JSON.parse(localStorage.getItem('reel.landedFeed') || '{}')).some((f) => f?.snap && Object.keys(f.snap).length), { what: 'the landed baseline', timeout: 10000 });
  assert.equal(await title(page), 'Movies · VibeReel', 'the page’s name while nothing is ready');

  await hide(page, true);
  const n0 = activityGets(srv);
  await sleep(9000);
  const n1 = activityGets(srv);
  assert(n1 - n0 <= 1, 'a background tab polls at the slow rate, not every 4 s: ' + (n1 - n0) + ' requests in 9 s');

  landImport(w, grab);
  const t1 = Date.now();
  await page.waitFor(() => document.title.startsWith('Ready: '), { what: 'the tab says Ready', timeout: 60000 });
  t.log('ready after ' + (Date.now() - t1) + ' ms hidden');
  assert.equal(await title(page), 'Ready: ' + grab.title + ' · VibeReel');

  // back in the tab the page has its name again; the bell carries the landing from here
  await hide(page, false);
  await page.waitFor(() => /new/.test(document.querySelector('button[aria-label^="Notifications"]')?.getAttribute('aria-label') || ''), { what: 'the bell counts the landing', timeout: 10000 });
  assert.equal(await title(page), 'Movies · VibeReel', 'the page’s name again once the tab is looked at, the landing still unseen in the bell');
  await clickOn(page, BELL_BTN, /Notifications/, { scope: 'doc' });
  await dialogUp(page, 'Notifications');
  assert.equal(await title(page), 'Movies · VibeReel');
});

test('web ready tab: a tab that loads in the background also says Ready when a download lands', { app: 'web', timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const grab = w.ml.activity.find((a) => a.id === 'q-movie-900001');
  assert(grab && grab.status === 'downloading', 'the seed has a movie downloading');

  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { path: '/movies' });
  await page.waitFor(() => Object.values(JSON.parse(localStorage.getItem('reel.landedFeed') || '{}')).some((f) => f?.snap && Object.keys(f.snap).length), { what: 'the landed baseline', timeout: 10000 });

  // the page starts over while nobody looks at it, as a tab opened in the background does
  await hide(page, true);
  await sleep(1500); // a request sent while the tab was still in view has been answered
  const n0 = activityGets(srv);
  await page.reload();
  await until(() => activityGets(srv) > n0, 'an activity request from the tab that loaded hidden', 20000);

  landImport(w, grab);
  await page.waitFor(() => document.title.startsWith('Ready: '), { what: 'the tab says Ready', timeout: 90000 });
  assert.equal(await title(page), 'Ready: ' + grab.title + ' · VibeReel');
  await hide(page, false);
});

test('web ready tab: a title added just before the tab is left, its download not in the feed yet, still renames the tab when it lands', { app: 'web', timeout: 300000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  // the indexers are still being searched when the tab is left: the fake puts a
  // grab into the feed with the add itself, so that one is held back
  w.ml.activity = Object.assign([], { push: () => 0 });
  const target = w.ml.lookup('movie', '900008');
  assert(target && !target.added, 'a catalog title that is not in the library');

  await bootWeb(t, { path: '/lookup/movie/900008' });
  await waitRoute(page, 'lookup', { path: '/lookup/movie/900008' });
  await until(() => activityGets(srv) > 0, 'the first activity answer', 10000);
  await clickOn(page, 'button', /^Add to library$/);
  await until(() => srv.requests({ origin: 'ml', method: 'POST', path: '/api/library' })[0]?.status === 202, 'POST /api/library', 8000);
  assert.equal(w.ml.activity.length, 0, 'no grab in the feed yet');
  await hide(page, true);
  await sleep(1500); // a request sent while the tab was still in view has been answered

  // the download starts: only a request from the hidden tab can find it
  w.ml.activity = [];
  const grab = addPending(w, { type: 'movie', media_id: '900008' });
  await page.waitFor(() => Object.values(JSON.parse(localStorage.getItem('reel.landedFeed') || '{}')).some((f) => f?.snap && Object.keys(f.snap).includes('movie:900008')), { what: 'the hidden tab has seen the download', timeout: 90000 });
  landImport(w, grab);
  // a minute after it was hidden Chrome wakes the tab's timers once a minute:
  // the request that misses the grab and the library check each wait for one
  await page.waitFor(() => document.title.startsWith('Ready: '), { what: 'the tab says Ready', timeout: 180000 });
  assert.equal(await title(page), 'Ready: ' + target.title + ' · VibeReel');
  await hide(page, false);
});

test('web ready tab: with nothing downloading a background tab asks for nothing', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  srv.world.ml.activity = [];
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { path: '/movies' });
  await until(() => activityGets(srv) > 0, 'the first activity answer', 10000);
  await sleep(500);
  await hide(page, true);
  const n0 = activityGets(srv);
  await sleep(34000); // longer than the slow rate (30 s)
  assert.equal(activityGets(srv) - n0, 0, 'no activity request from the hidden tab');
  assert.equal(await title(page), 'Movies · VibeReel');
});
