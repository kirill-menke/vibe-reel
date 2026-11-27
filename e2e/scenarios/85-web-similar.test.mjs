/* Desktop web client: "More Like This" at the foot of a show's page
 * (phone/src/screens/SeriesDetail.svelte, shared with the phone): the library's
 * shows from GET /Items/<seriesId>/Similar, under the cast. A tile opens that
 * show at /show/<id>, by Enter and by click; the rail is absent when the
 * answer is empty or the request fails.
 * Seed: Northern Line and Electric Orchard share the genre Drama; Paper
 * Kingdom (Comedy) shares none with any show.
 * UI-agnostic: the region's label, the tiles' names, the address, requests. */
import { test, assert } from '../lib/runner.mjs';
import { series } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn, webKey, historyBack } from '../lib/web.mjs';

const RAIL = '[aria-label="More Like This"]';
const similarCalls = (srv, id) => srv.requests({ origin: 'jf', method: 'GET', path: '/Items/' + id + '/Similar' });

/* the shown page's More Like This: its tiles' names, and what stands before it */
const railView = (page) => page.eval((sel) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const rail = route?.querySelector(sel);
  if (!rail || !rail.checkVisibility()) return null;
  const before = rail.previousElementSibling;
  return {
    heading: rail.querySelector('h2')?.textContent.trim(),
    tiles: [...rail.querySelectorAll('[role="link"]')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label')),
    after: before?.getAttribute('aria-label') || before?.querySelector('h2')?.textContent.trim() || null
  };
}, RAIL);
const railUp = (page) => page.waitFor((sel) => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.querySelector(sel + ' [role="link"]'), { what: 'the More Like This rail', timeout: 10000 }, RAIL);

test('web similar: a show\'s page ends with More Like This under the cast; Enter on a tile opens /show/<id>, Back returns, a click opens it too', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const eo = series(w, 'Electric Orchard');
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await railUp(page);
  const v = await railView(page);
  t.log(JSON.stringify(v));
  assert.equal(v.heading, 'More Like This');
  assert.deepEqual(v.tiles, [eo.Name], 'the library\'s shows that share a genre, not the show itself');
  assert(/cast/i.test(v.after || ''), 'the rail follows the cast: ' + v.after);
  const calls = similarCalls(srv, nl.Id);
  assert.equal(calls.length, 1, 'one /Similar request');
  const q = new URLSearchParams(calls[0].search);
  assert.equal(q.get('Limit'), '12');
  assert.equal(q.get('Fields'), null, 'no Fields');

  // keyboard: the tile is a tab stop, Enter opens the show
  await page.eval((sel) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    route.querySelector(sel + ' [role="link"]').focus();
  }, RAIL);
  await webKey(page, 'Enter');
  await waitRoute(page, 'detail', { h1: eo.Name, path: '/show/' + eo.Id });

  // that page has its own rail, with the show we came from
  await railUp(page);
  assert.deepEqual((await railView(page)).tiles, [nl.Name]);
  await historyBack(page);
  await waitRoute(page, 'detail', { h1: nl.Name, path: '/show/' + nl.Id });

  // pointer
  await clickOn(page, RAIL + ' [role="link"]', new RegExp('^' + eo.Name + '$'));
  await waitRoute(page, 'detail', { h1: eo.Name, path: '/show/' + eo.Id });
});

test('web similar: no rail when nothing is similar, and none when the request fails', { app: 'web', allowErrors: [/Similar/, /500/] }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const pk = series(w, 'Paper Kingdom');
  await bootWeb(t, { path: '/show/' + pk.Id });
  await waitRoute(page, 'detail', { h1: pk.Name });
  const empty = await until(() => similarCalls(srv, pk.Id)[0], 'the /Similar answer');
  assert.equal(empty.status, 200);
  await page.waitFor(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.innerText.includes('Season 1'), { what: 'the seasons' });
  assert.equal(await railView(page), null, 'an empty answer draws no rail');

  const nl = series(w, 'Northern Line');
  const f = srv.fault({ origin: 'jf', path: '/Items/' + nl.Id + '/Similar' }, { status: 500 });
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await until(() => f.hits > 0, 'the failed /Similar request');
  await page.waitFor(() => [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.innerText.includes('Season 1'), { what: 'the seasons' });
  assert.equal(await railView(page), null, 'a failed request draws no rail');
  assert((await page.eval(() => document.querySelector('[role="alert"]')?.textContent || '')) === '', 'and no error is shown');
  f.remove();
});
