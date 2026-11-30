/* Phone: the season a show's page opens on.
 * It is the season of the episode the gold button plays (/Shows/NextUp), so
 * the button, the selected season and the "Up next" row agree (the row's menu
 * is a long press, so the row has to be on the page that opens); without a
 * NextUp answer it is the first season not fully watched
 * (phone/src/screens/SeriesDetail.svelte loadSeasons).
 * UI-agnostic: the button's text, the resume line's text, the selected tab, the rows' text. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, setPlayed } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

/* the show's page from the Shows tab, its rows up → { button, season, rows: [{ title, upNext }] } */
async function open(t) {
  const { page, srv } = t;
  const nl = series(srv.world, 'Northern Line');
  await bootPhone(t);
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + nl.Name));
  return page.waitFor((name) => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    if (top?.querySelector('.detail__title')?.textContent.trim() !== name) return null;
    const rows = [...top.querySelectorAll('.episode')].filter((r) => r.checkVisibility());
    const button = top.querySelector('.btn--primary')?.textContent.replace(/\s+/g, ' ').trim() || '';
    if (!rows.length || !/S\d+ · E\d+/.test(button)) return null;
    return {
      button,
      season: top.querySelector('[role="tab"][aria-selected="true"]')?.textContent.replace(/\s+/g, ' ').trim() || '',
      rows: rows.map((r) => ({ title: r.querySelector('.episode__title')?.textContent.trim() || '', upNext: /Up next/.test(r.textContent) })),
      resume: top.querySelector('.detail__resume')?.textContent.trim() || ''
    };
  }, { what: 'the show page with its button and episode rows', timeout: 10000 }, nl.Name);
}

test('phone season: with the next episode in season 2 and season 1 unfinished, the page opens on Season 2 with that episode marked Up next', { app: 'phone', timeout: 60000 }, async (t) => {
  const w = t.srv.world;
  const nl = series(w, 'Northern Line');
  setPlayed(w, 'alice', ep(w, nl, 2, 1));
  const s = await open(t);
  assert.equal(s.button, 'Play S2 · E2', 'the button plays the NextUp episode');
  assert.equal(s.season, 'Season 2', 'the selected season holds that episode');
  assert.deepEqual(s.rows.filter((r) => r.upNext).map((r) => r.title), [ep(w, nl, 2, 2).Name], 'its row is the one marked Up next');
});

test('phone season: with an episode of season 1 in progress the page opens on Season 1', { app: 'phone', timeout: 60000 }, async (t) => {
  const w = t.srv.world;
  const nl = series(w, 'Northern Line');
  const s = await open(t);
  assert.equal(s.button, 'Resume S1 · E3');
  assert(s.resume.startsWith(ep(w, nl, 1, 3).Name + ' · '), 'the line above Resume names the episode: ' + s.resume);
  assert.match(s.resume, / · \d+ min left$/, 'the line above Resume ends in the time left');
  assert.equal(s.season, 'Season 1');
  assert(s.rows.some((r) => r.title === ep(w, nl, 1, 3).Name), 'the episode in progress is among the rows');
});

test('phone season: with every episode watched the button offers the first one again', { app: 'phone', timeout: 60000 }, async (t) => {
  const w = t.srv.world;
  const nl = series(w, 'Northern Line');
  for (const sid of nl.childIds) for (const id of w.items.get(sid).childIds) setPlayed(w, 'alice', w.items.get(id));
  const s = await open(t);
  assert.equal(s.button, 'Play again S1 · E1', 'a rewatch is named as one');
  assert.equal(s.season, 'Season 1');
});
