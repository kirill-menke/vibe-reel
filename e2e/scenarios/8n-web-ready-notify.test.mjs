/* Desktop web client: a system notification says when a requested title is
 * ready (web/src/lib/readynotify.js, the permission asked by
 * src/lib/lookup.svelte.js addToLibrary). The first Add asks the browser,
 * inside the click, once per browser; the toast then says what an Allow
 * gets. With the permission, a title that lands while the tab is in the
 * background gets a notification beside the tab's "Ready: …" title; a click
 * on it opens the title's page.
 * window.Notification is a stub put in before the page's own scripts: it
 * records the requests for permission (and whether the click's activation
 * was still on), the notifications made and their close().
 * "Hidden" as in 8f-web-ready-tab: a real visibilitychange, focus emulation
 * off while hidden. */
import { test, assert } from '../lib/runner.mjs';
import { landImport } from '../lib/world.mjs';
import { setHidden } from '../lib/phone.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

const stub = (perm) => `(() => {
  let p = ${JSON.stringify(perm)};
  window.__asks = [];
  window.__notes = [];
  class N {
    constructor(title, opts = {}) {
      Object.assign(this, { title, body: opts.body, tag: opts.tag, icon: opts.icon, closed: false });
      window.__notes.push(this);
    }
    close() {
      this.closed = true;
      this.onclose?.();
    }
    static get permission() {
      return p;
    }
    static requestPermission() {
      window.__asks.push(navigator.userActivation.isActive);
      return new Promise((res) => (window.__answer = (a) => res((p = a))));
    }
  }
  window.Notification = N;
})();`;

const hide = async (page, hidden) => {
  if (hidden) await page.s.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await setHidden(page, hidden);
  if (!hidden) await page.s.send('Emulation.setFocusEmulationEnabled', { enabled: true });
};
// the toast's text, without its Undo
const toastText = (page) =>
  page.waitFor(() => [...document.querySelectorAll('[role="status"], .toast')].filter((e) => e.checkVisibility()).map((e) => e.textContent.replace(/\s+/g, ' ').trim().replace(/ Undo$/, '')).find((x) => x.startsWith('Added')) || null, { what: 'the add toast', timeout: 8000 });

test('web ready notify: the first Add asks the browser once, inside the click, and the toast says what an Allow gets; a later Add does not ask again', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const [a, b] = ['900008', '900009'].map((id) => w.ml.lookup('movie', id));
  assert(a && !a.added && b && !b.added, 'two catalog titles not in the library');
  await page.s.send('Page.addScriptToEvaluateOnNewDocument', { source: stub('default') });

  await bootWeb(t, { path: '/lookup/movie/900008?t=' + encodeURIComponent(a.title) });
  await waitRoute(page, 'lookup', { path: /^\/lookup\/movie\/900008/ });
  await clickOn(page, 'button', /^Add to library$/);
  assert.equal(await toastText(page), 'Added — “' + a.title + '” will be in Movies when it’s ready. Allow notifications to get a message then, as long as a VibeReel tab stays open');
  assert.deepEqual(await page.eval(() => window.__asks), [true], 'asked once, while the click still counted');
  await page.eval(() => (window.__answer('default'), true)); // the prompt is dismissed: still undecided

  await page.goto(srv.urls.web + '/lookup/movie/900009?t=' + encodeURIComponent(b.title));
  await waitRoute(page, 'lookup', { path: /^\/lookup\/movie\/900009/ });
  await clickOn(page, 'button', /^Add to library$/);
  assert.equal(await toastText(page), 'Added — “' + b.title + '” will be in Movies when it’s ready');
  assert.deepEqual(await page.eval(() => window.__asks), [], 'not asked again in this browser');
});

test('web ready notify: with the permission, a download that lands in a background tab gets a notification; a click on it opens the title', { app: 'web', timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const grab = w.ml.activity.find((x) => x.id === 'q-movie-900001');
  assert(grab && grab.status === 'downloading', 'the seed has a movie downloading');
  await page.s.send('Page.addScriptToEvaluateOnNewDocument', { source: stub('granted') });

  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { path: '/movies' });
  await page.waitFor(() => Object.values(JSON.parse(localStorage.getItem('reel.landedFeed') || '{}')).some((f) => f?.snap && Object.keys(f.snap).length), { what: 'the landed baseline', timeout: 10000 });
  assert.equal(await page.eval(() => window.__notes.length), 0, 'nothing at boot');

  await hide(page, true);
  landImport(w, grab);
  await page.waitFor(() => window.__notes.length > 0, { what: 'a notification', timeout: 60000 });
  const notes = await page.eval(() => window.__notes.map(({ title, body, tag, closed }) => ({ title, body, tag, closed })));
  assert.deepEqual(notes, [{ title: 'Ready to watch', body: grab.title, tag: 'movie:' + grab.media_id, closed: false }]);
  assert.equal(await page.eval(() => document.title), 'Ready: ' + grab.title + ' · VibeReel', 'the tab title says it too');

  await page.eval(() => (window.__notes[0].onclick(), true));
  assert.equal(await page.eval(() => window.__notes[0].closed), true, 'the clicked notification goes');
  await hide(page, false);
  await waitRoute(page, 'detail', { h1: grab.title });
});
