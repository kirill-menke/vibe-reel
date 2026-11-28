/* Desktop web client: the season a show's page opens on.
 * It is the season of the episode the gold button plays (/Shows/NextUp), so
 * the button, the selected season and the "Up next" row agree; without a
 * NextUp answer it is the first season not fully watched
 * (phone/src/screens/SeriesDetail.svelte loadSeasons).
 * UI-agnostic: the button's text, the selected tab, the rows' text. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, setPlayed } from '../lib/world.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

/* the visible show page once its rows are up → { button, season, rows: [{ title, status }] } */
const state = (page) => page.waitFor(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const rows = [...(route?.querySelectorAll('.episode') || [])].filter((r) => r.checkVisibility());
  const button = route?.querySelector('.btn--primary')?.textContent.replace(/\s+/g, ' ').trim() || '';
  if (!rows.length || !/S\d+ · E\d+/.test(button)) return null;
  return {
    button,
    season: route.querySelector('[role="tab"][aria-selected="true"]')?.textContent.replace(/\s+/g, ' ').trim() || '',
    rows: rows.map((r) => ({ title: r.querySelector('.episode__title')?.textContent.trim() || '', upNext: /Up next/.test(r.textContent) }))
  };
}, { what: 'the show page with its button and episode rows', timeout: 10000 });

async function open(t) {
  const nl = series(t.srv.world, 'Northern Line');
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(t.page, 'detail', { h1: nl.Name });
  return state(t.page);
}

test('web season: with the next episode in season 2 and season 1 unfinished, the page opens on Season 2 with that episode marked Up next', { app: 'web', timeout: 60000 }, async (t) => {
  const w = t.srv.world;
  const nl = series(w, 'Northern Line');
  setPlayed(w, 'alice', ep(w, nl, 2, 1));
  const s = await open(t);
  assert.equal(s.button, 'Play S2 · E2', 'the button plays the NextUp episode');
  assert.equal(s.season, 'Season 2', 'the selected season holds that episode');
  assert.deepEqual(s.rows.filter((r) => r.upNext).map((r) => r.title), [ep(w, nl, 2, 2).Name], 'its row is the one marked Up next');
});

test('web season: with an episode of season 1 in progress the page opens on Season 1', { app: 'web', timeout: 60000 }, async (t) => {
  const w = t.srv.world;
  const nl = series(w, 'Northern Line');
  const s = await open(t);
  assert.equal(s.button, 'Resume S1 · E3');
  assert.equal(s.season, 'Season 1');
  assert(s.rows.some((r) => r.title === ep(w, nl, 1, 3).Name), 'the episode in progress is among the rows');
});

test('web season: when the next episode does not answer, the rows still come, on the first season not fully watched', { app: 'web', timeout: 60000 }, async (t) => {
  const w = t.srv.world;
  const nl = series(w, 'Northern Line');
  setPlayed(w, 'alice', ep(w, nl, 2, 1));
  const hold = t.srv.fault({ origin: 'jf', path: '/Shows/NextUp' }, { hang: true });
  const t0 = Date.now();
  const s = await open(t);
  hold.remove();
  assert.equal(s.season, 'Season 1', 'the first season with something left to watch');
  assert(s.rows.some((r) => r.title === ep(w, nl, 1, 3).Name), 'its rows are up');
  assert(Date.now() - t0 < 8000, 'well before the request would time out (30 s)');
});

test('web season: Retry after the seasons failed asks for the next episode again and opens on its season', { app: 'web', timeout: 60000, allowErrors: [/the server responded with a status of 500/] }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  setPlayed(w, 'alice', ep(w, nl, 2, 1));
  // the first try: neither the seasons nor the next episode answer
  const noSeasons = srv.fault({ origin: 'jf', path: '/Shows/' + nl.Id + '/Seasons' }, { status: 500 });
  const noNext = srv.fault({ origin: 'jf', path: '/Shows/NextUp' }, { status: 500 });
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await page.waitFor(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.innerText.includes('Couldn’t load the seasons'), { what: 'the seasons error card', timeout: 15000 });
  noSeasons.remove();
  noNext.remove();
  await clickOn(page, 'button', /^Retry$/);
  const s = await state(page);
  assert.equal(s.season, 'Season 2', 'the retry opens on the season of the NextUp episode, not on the first unfinished one');
  assert.deepEqual(s.rows.filter((r) => r.upNext).map((r) => r.title), [ep(w, nl, 2, 2).Name], 'its row is marked Up next');
});
