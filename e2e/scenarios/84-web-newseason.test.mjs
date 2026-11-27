/* Desktop web client: a season the library does not have yet, on the show's
 * own page (phone/src/screens/SeriesDetail.svelte, shared with the phone).
 * The news feed's seasons of the show sit last in the season tablist; a
 * selected one shows a message in place of the episode rows:
 *  - an aired season offers "Get season N" → POST /api/news/search, then the
 *    button reads Searching;
 *  - an upcoming one says when it premieres and offers nothing to click.
 * UI-agnostic: the tablist's roles, button names, text, requests. */
import { test, assert } from '../lib/runner.mjs';
import { series } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

const writes = (srv) => srv.log.filter((e) => e.method !== 'GET' && e.method !== 'HEAD' && e.method !== 'OPTIONS');

/* the season tabs of the page, and the text and buttons under them */
const seasonView = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const list = route?.querySelector('[role="tablist"][aria-label="Seasons"]');
  if (!list) return null;
  const tabs = [...list.querySelectorAll('[role="tab"]')].map((t) => ({ name: t.textContent.replace(/\s+/g, ' ').trim(), selected: t.getAttribute('aria-selected') === 'true' }));
  const panel = list.parentElement.nextElementSibling;
  return { tabs, text: panel.innerText.replace(/\s+/g, ' ').trim(), buttons: [...panel.querySelectorAll('button')].filter((b) => b.checkVisibility()).map((b) => ({ name: b.textContent.trim(), busy: b.getAttribute('aria-busy') === 'true', disabled: b.disabled })) };
});
const selectSeason = async (page, n) => {
  await page.waitFor((n) => [...document.querySelectorAll('[role="tablist"][aria-label="Seasons"] [role="tab"]')].some((t) => t.checkVisibility() && t.textContent.trim() === 'Season ' + n), { what: 'a Season ' + n + ' tab', timeout: 10000 }, n);
  await clickOn(page, '[role="tab"]', new RegExp('^Season ' + n + '$'));
  return page.waitFor((n) => [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].some((t) => t.checkVisibility() && t.textContent.trim() === 'Season ' + n), { what: 'Season ' + n + ' selected' }, n);
};

test('web new season: an aired season the library lacks is the last season tab; Get season 5 sends POST /api/news/search and the button reads Searching', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const aired = w.ml.news.find((n) => n.kind === 'aired');
  const show = series(w, aired.title);
  await bootWeb(t, { path: '/show/' + show.Id });
  await waitRoute(page, 'detail', { h1: show.Name });
  await selectSeason(page, aired.season);
  const v = await seasonView(page);
  t.log(JSON.stringify(v));
  assert.deepEqual(v.tabs.map((x) => x.name), [...show.childIds.map((id) => w.items.get(id).Name), 'Season ' + aired.season], 'the library\'s seasons, then the new one');
  assert(v.text.includes('Season 5 isn’t in your library yet'), 'says what is missing: ' + v.text);
  assert(/Out since \w+ \d+.* · 4 of 8 episodes/.test(v.text), 'says what is out: ' + v.text);
  assert.deepEqual(v.buttons, [{ name: 'Get season 5', busy: false, disabled: false }], 'one button');
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'selecting the tab wrote nothing');

  const s0 = w.ml.searches.length;
  await clickOn(page, 'button', /^Get season 5$/);
  const post = await until(() => srv.requests({ origin: 'ml', method: 'POST', path: '/api/news/search' })[0], 'POST /api/news/search');
  assert.equal(post.status, 202);
  const search = w.ml.searches[s0];
  assert(search && search.id === aired.media_id && search.season === 5, 'searched that season: ' + JSON.stringify(search));
  await page.waitFor(() => {
    const b = [...document.querySelectorAll('[data-route][data-key] button')].find((x) => x.checkVisibility() && x.textContent.trim() === 'Searching');
    return b && b.getAttribute('aria-busy') === 'true';
  }, { what: 'the button reads Searching' });
  assert((await seasonView(page)).text.includes('Searching…'), 'the message follows the search');
});

test('web new season: an upcoming season says when it premieres and offers no Get', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const upcoming = w.ml.news.find((n) => n.kind === 'upcoming');
  const show = series(w, upcoming.title);
  await bootWeb(t, { path: '/show/' + show.Id });
  await waitRoute(page, 'detail', { h1: show.Name });
  await selectSeason(page, upcoming.season);
  const v = await seasonView(page);
  t.log(JSON.stringify(v));
  assert.equal(v.tabs.at(-1).name, 'Season ' + upcoming.season, 'the new season is the last tab');
  assert(v.text.includes('Season 4 isn’t out yet'), v.text);
  assert(/Premieres \w+ \d+.* · Downloads when it airs/.test(v.text), 'premiere date: ' + v.text);
  assert.deepEqual(v.buttons, [], 'nothing to click');

  // back to a season the library has: its episodes return
  const first = w.items.get(show.childIds[0]);
  await clickOn(page, '[role="tab"]', new RegExp('^' + first.Name + '$'));
  await page.waitFor((name) => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.innerText.includes(name), { what: 'the first season\'s episodes' }, w.items.get(first.childIds[0]).Name);
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'nothing written');
});
