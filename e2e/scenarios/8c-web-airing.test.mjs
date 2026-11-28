/* Desktop web client: the next episode that has not aired yet, on the show's
 * own page (phone/src/screens/SeriesDetail.svelte, shared with the phone).
 * A continuing show's season list ends with one dimmed row for it: its
 * number, its title and "Airs <date>" (Sonarr's air_date from
 * /api/metadata/tv/<tvdb>). The row is not a control: no click, no Tab stop,
 * no ⋯. Episodes that aired and are missing are not listed, other seasons
 * do not get the row, and an ended show's page never asks for the metadata.
 * The seed has no unaired episode: the case is set up in the world (the
 * fake dates episode i of season index k at now − (400 − 100k − 7i) days).
 * UI-agnostic: the tablist's roles, the rows' text and attributes, requests. */
import { test, assert } from '../lib/runner.mjs';
import { series } from '../lib/world.mjs';
import { sleep } from '../lib/page.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/* '2026-12-03' → '3 Dec 2026' */
const pretty = (ymd) => +ymd.slice(8) + ' ' + MON[+ymd.slice(5, 7) - 1] + ' ' + ymd.slice(0, 4);

/* the visible page's episode rows */
const rows = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return [...route.querySelectorAll('.episode')].filter((r) => r.checkVisibility()).map((r) => ({
    num: r.querySelector('.episode__num')?.textContent.trim() || '',
    title: r.querySelector('.episode__title')?.textContent.trim() || '',
    status: r.querySelector('.episode__status')?.textContent.trim() || '',
    disabled: r.getAttribute('aria-disabled') === 'true',
    tabStop: r.tabIndex >= 0,
    buttons: r.querySelectorAll('button').length
  }));
});
const selectSeason = async (page, name) => {
  await clickOn(page, '[role="tab"]', new RegExp('^' + name + '$'));
  await page.waitFor((name) => [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].some((t) => t.checkVisibility() && t.textContent.trim() === name), { what: name + ' selected' }, name);
};
/* the episode list's request alone (…/trailer is the Trailer button's) */
const metaRequests = (srv, tvdb) => srv.requests({ origin: 'ml' }).filter((e) => e.path === '/api/metadata/tv/' + tvdb);

test('web airing: a continuing show’s current season ends with the next unaired episode, dimmed, with its air date; it is no control and other seasons do not get it', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = series(w, 'The Hollow Signal');
  const tvdb = show.ProviderIds.Tvdb;
  show.Status = 'Continuing';
  // season 4 gets episodes 7–15 in Sonarr: E7–E14 aired and are missing, E15 airs in 5 days
  w.ml.lookup('tv', tvdb).seasons[3] = 15;
  const airs = w.ml.date(w.now + 5 * 86_400_000);
  const seasons = show.childIds.map((id) => w.items.get(id));
  const s4 = seasons.find((s) => s.IndexNumber === 4);

  await bootWeb(t, { path: '/show/' + show.Id });
  await waitRoute(page, 'detail', { h1: show.Name });
  await selectSeason(page, s4.Name);
  await page.waitFor(() => [...document.querySelectorAll('.episode .episode__status')].some((e) => e.checkVisibility() && /^Airs /.test(e.textContent.trim())), { what: 'the row of the unaired episode', timeout: 10000 });
  const v = await rows(page);
  t.log(JSON.stringify(v.slice(-2)));
  assert.equal(v.length, s4.childIds.length + 1, 'the season’s episodes and one more row; the aired, missing E7–E14 are not listed');
  const last = v.at(-1);
  assert.deepEqual({ num: last.num, title: last.title, status: last.status }, { num: 'E15', title: 'Episode 15', status: 'Airs ' + pretty(airs) }, 'the last row names the episode and its date');
  assert(last.disabled && !last.tabStop && last.buttons === 0, 'not a control: aria-disabled, no Tab stop, no ⋯: ' + JSON.stringify(last));
  assert(v.slice(0, -1).every((r) => !r.disabled && r.tabStop && !/^Airs/.test(r.status)), 'the episodes above it stay playable');
  assert.equal(metaRequests(srv, tvdb).length, 1, 'one metadata request');

  // a click on it starts nothing
  const p0 = srv.requests({ origin: 'jf', method: 'POST' }).filter((e) => /PlaybackInfo/.test(e.path)).length;
  await clickOn(page, '.episode', /Episode 15/);
  await sleep(400);
  assert.equal(srv.requests({ origin: 'jf', method: 'POST' }).filter((e) => /PlaybackInfo/.test(e.path)).length, p0, 'a click plays nothing');
  assert.equal(await page.eval(() => location.pathname), '/show/' + show.Id, 'and leaves the page');

  // another season: its own episodes only
  const s1 = seasons.find((s) => s.IndexNumber === 1);
  await selectSeason(page, s1.Name);
  await page.waitFor((n) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return [...route.querySelectorAll('.episode')].filter((r) => r.checkVisibility()).length === n && !/Airs /.test(route.innerText);
  }, { what: 'season 1 without the row', timeout: 10000 }, s1.childIds.length);
});

test('web airing: an ended show’s page does not ask for the episode metadata and lists only its episodes', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = series(w, 'The Hollow Signal');
  const tvdb = show.ProviderIds.Tvdb;
  assert.equal(show.Status, 'Ended', 'the seed’s show is ended');
  w.ml.lookup('tv', tvdb).seasons[3] = 15; // Sonarr would know a future episode
  const s4 = show.childIds.map((id) => w.items.get(id)).find((s) => s.IndexNumber === 4);

  await bootWeb(t, { path: '/show/' + show.Id });
  await waitRoute(page, 'detail', { h1: show.Name });
  await selectSeason(page, s4.Name);
  await until(() => srv.requests({ origin: 'jf', path: '/Items/' + show.Id + '/Similar' })[0], 'the page’s last request', 8000);
  await page.waitFor((n) => document.querySelectorAll('.episode').length === n, { what: 'season 4’s rows', timeout: 10000 }, s4.childIds.length);
  await sleep(500);
  assert.deepEqual(metaRequests(srv, tvdb).map((e) => e.path), [], 'no metadata request');
  assert((await rows(page)).every((r) => !r.disabled && !/^Airs/.test(r.status)), 'no unaired row');
});
