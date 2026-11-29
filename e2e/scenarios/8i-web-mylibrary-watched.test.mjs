/* Desktop web client: /my-library says which of the user's titles they have
 * already watched (phone/src/screens/MyLibrary.svelte, shared with the phone).
 * A title in the library reads "In your library"; once the signed-in user has
 * watched it (a movie: played; a show: no episode left) the line is
 * "In your library · Watched". It is their own state, not another member's,
 * and a title marked on its page says so after Back.
 * UI-agnostic: the page's text per title, the route, the fake's user data. */
import { test, assert } from '../lib/runner.mjs';
import { movie, series, ep, setPlayed } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn, historyBack } from '../lib/web.mjs';

/* nicole has no profile picture: the avatar falls back to her initial on the 404 */
const NO_PIC = /status of 404 .*\/UserImage\?userId=[0-9a-f]{32}&/;

/* the visible route's rows: [title, status line] of every title button */
const inPage = () => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return [...(route?.querySelectorAll('button') || [])].map((b) => b.innerText.split('\n').map((s) => s.trim()).filter(Boolean)).filter((l) => l.length === 3).map((l) => [l[0], l[2]]);
};
const rows = (page) => page.eval(inPage);
const rowIs = (page, title, want) => page.waitFor(`(${inPage})().some(([n, s]) => n === ${JSON.stringify(title)} && s === ${JSON.stringify(want)})`, { what: `${title}: ${want}`, timeout: 10000 });

test('web my library: a watched title reads "In your library · Watched" (her own state; a show only with every episode), and one marked on its page says so after Back', { app: 'web', allowErrors: [NO_PIC], timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const harbor = movie(w, 'The Silent Harbor');
  const seen = movie(w, 0) === harbor ? movie(w, 1) : movie(w, 0);
  const done = series(w, 'Paper Kingdom');
  const begun = series(w, 'Electric Orchard');
  w.ml.own('movie', harbor.ProviderIds.Tmdb, 'nicole', { at: '2026-10-04T10:00:00Z' });
  w.ml.own('movie', seen.ProviderIds.Tmdb, 'nicole', { at: '2026-10-03T10:00:00Z' });
  w.ml.own('tv', done.ProviderIds.Tvdb, 'nicole', { at: '2026-10-02T10:00:00Z' });
  w.ml.own('tv', begun.ProviderIds.Tvdb, 'nicole', { at: '2026-10-01T10:00:00Z' });
  w.ml.own('movie', '900006', 'nicole', { at: '2026-09-30T10:00:00Z' }); // not in the library
  setPlayed(w, 'nicole', seen);
  setPlayed(w, 'alice', harbor); // somebody else's state is not hers
  for (const sid of done.childIds) for (const eid of w.items.get(sid).childIds) setPlayed(w, 'nicole', w.items.get(eid));
  setPlayed(w, 'nicole', ep(w, begun, 1, 1));

  await bootWeb(t, { path: '/my-library', user: 'nicole' });
  await waitRoute(page, 'mylibrary', { h1: 'My library' });
  await rowIs(page, seen.Name, 'In your library · Watched');
  await rowIs(page, done.Name, 'In your library · Watched');
  const r = Object.fromEntries(await rows(page));
  t.log(JSON.stringify(r));
  assert.equal(r[harbor.Name], 'In your library', 'watched by alice only');
  assert.equal(r[begun.Name], 'In your library', 'a show with episodes left');
  assert.equal(r['Secret Canyon'], 'Waiting for a release');

  // open it, mark it watched there, go back: the row follows
  await clickOn(page, 'button', /^The Silent Harbor/);
  await waitRoute(page, 'detail', { h1: harbor.Name });
  await clickOn(page, 'button[aria-pressed="false"]', /^Mark as watched$/);
  await until(() => srv.events.some((e) => e.kind === 'played' && e.itemId === harbor.Id), 'the server marks it played', 8000);
  await historyBack(page);
  await waitRoute(page, 'mylibrary', { h1: 'My library' });
  await rowIs(page, harbor.Name, 'In your library · Watched');
});
