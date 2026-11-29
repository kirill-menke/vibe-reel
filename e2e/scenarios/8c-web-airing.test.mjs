/* Desktop web client: the next episode that has not aired yet, on the show's
 * own page (phone/src/screens/SeriesDetail.svelte, shared with the phone).
 * A continuing show's season list ends with one dimmed row for it: its
 * number, its title and "Airs <date>" (Sonarr's air_date from
 * /api/metadata/tv/<tvdb>). The row is not a control: no click, no Tab stop,
 * no ⋯. Episodes that aired and are missing are not listed, other seasons
 * do not get the row, and an ended show's page never asks for the metadata.
 * Whoever has watched every episode of the running show also reads the date
 * above the page's title, a badge "Next episode airs <date>", on the first screen.
 * The seed has no unaired episode: the case is set up in the world (the
 * fake dates episode i of season index k at now − (400 − 100k − 7i) days).
 * UI-agnostic: the tablist's roles, the rows' text and attributes, requests. */
import { test, assert } from '../lib/runner.mjs';
import { series, setPlayed } from '../lib/world.mjs';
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
    role: r.getAttribute('role'),
    disabled: r.hasAttribute('aria-disabled'),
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
/* the meta line under the visible page's title, as one string */
const headMeta = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return (route?.querySelector('h1')?.parentElement?.querySelector('.meta')?.innerText || '').replace(/\s+/g, ' ').trim();
});
/* the badge above the visible page's title, its text ('' while the line is empty) */
const headBadge = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return (route?.querySelector('.detail__head > .detail__eyebrow .badge')?.textContent || '').replace(/\s+/g, ' ').trim();
});
/* the visible page's gold button */
const playButton = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return (route?.querySelector('.btn--primary')?.textContent || '').replace(/\s+/g, ' ').trim();
});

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
  assert(last.role === null && !last.disabled && !last.tabStop && last.buttons === 0, 'not a control: no button role, nothing disabled, no Tab stop, no ⋯: ' + JSON.stringify(last));
  assert(v.slice(0, -1).every((r) => r.role === 'button' && !r.disabled && r.tabStop && !/^Airs/.test(r.status)), 'the episodes above it stay playable');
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

test('web airing: with every episode watched the head says when the next one airs and the button offers a rewatch; with one left to watch it does neither', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = series(w, 'The Hollow Signal');
  const tvdb = show.ProviderIds.Tvdb;
  show.Status = 'Continuing';
  w.ml.lookup('tv', tvdb).seasons[4] = 1; // S5E1 airs in 7 days; nothing aired since the library's last episode
  const airs = w.ml.date(w.now + 7 * 86_400_000);
  const eps = show.childIds.flatMap((id) => w.items.get(id).childIds).map((id) => w.items.get(id));
  for (const e of eps.slice(0, -1)) setPlayed(w, 'alice', e);

  // one episode left: that one is what comes next for this viewer
  await bootWeb(t, { path: '/show/' + show.Id });
  await waitRoute(page, 'detail', { h1: show.Name });
  await until(() => metaRequests(srv, tvdb)[0], 'the metadata request', 8000);
  await page.waitFor(() => [...document.querySelectorAll('.episode')].some((e) => e.checkVisibility()), { what: 'the episode rows', timeout: 10000 });
  await sleep(600);
  const before = await headMeta(page);
  t.log('one left: ' + before);
  assert(/seasons?/.test(before) && !/airs/i.test(before), 'the meta line: ' + before);
  assert.equal(await headBadge(page), '', 'no air date above the title while an episode waits');
  assert.equal(await playButton(page), 'Play S4 · E' + eps.at(-1).IndexNumber, 'the button plays the episode that is left');

  // caught up: a badge above the title answers on the first screen
  setPlayed(w, 'alice', eps.at(-1));
  await page.reload();
  await waitRoute(page, 'detail', { h1: show.Name });
  const line = 'Next episode airs ' + pretty(airs);
  await page.waitFor((line) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return route?.querySelector('.detail__head > .detail__eyebrow .badge')?.textContent.replace(/\s+/g, ' ').trim() === line;
  }, { what: '"' + line + '" above the title', timeout: 10000 }, line);
  const after = await headMeta(page);
  t.log('caught up: ' + after);
  assert.equal(after, before, 'the meta line is as it was');
  const box = await page.eval(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const r = route.querySelector('.detail__head > .detail__eyebrow .badge').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, h1: route.querySelector('h1').getBoundingClientRect().top, vh: innerHeight, scrollY: document.scrollingElement.scrollTop };
  });
  assert(box.top > 0 && box.bottom <= box.h1 && box.h1 < box.vh && box.scrollY === 0, 'above the title, on the first screen, without scrolling: ' + JSON.stringify(box));
  // under the date the button does not read as the next thing to watch
  assert.equal(await playButton(page), 'Play again S1 · E1', 'a rewatch is named as one');

  // the page stays open until the day itself: back in the tab, the badge says "today"
  await page.eval((ymd) => {
    const Real = Date;
    const noon = new Real(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8), 12).getTime();
    globalThis.Date = class extends Real {
      constructor(...a) {
        if (a.length) super(...a);
        else super(noon);
      }
    };
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  }, airs);
  await page.waitFor(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return route?.querySelector('.detail__head > .detail__eyebrow .badge')?.textContent.replace(/\s+/g, ' ').trim() === 'Next episode airs today';
  }, { what: '"Next episode airs today" once the tab is looked at again on the day', timeout: 5000 });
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
