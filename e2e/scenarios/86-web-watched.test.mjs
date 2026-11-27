/* Desktop web client: the Watched pill on a title page names what a click
 * does while it is off (phone/src/screens/MovieDetail.svelte and
 * SeriesDetail.svelte, the `__WEB__` branch of the action's label):
 * "Mark as watched" with aria-pressed=false, "Watched" with aria-pressed=true.
 * A movie toggles by click and by keyboard (Enter, Space) and the server
 * follows; a show's pill carries the same words.
 * UI-agnostic: the button's text and pressed state, the fake's user data. */
import { test, assert } from '../lib/runner.mjs';
import { movie, series, userData } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, clickOn, webKey } from '../lib/web.mjs';

const PILL = '.actions button[aria-pressed]';
const WORDS = /^(Mark as watched|Watched)$/;

/* the shown page's watched pill: { text, on, focused } */
const pill = (page) => page.eval((sel, src) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const b = [...(route?.querySelectorAll(sel) || [])].find((e) => new RegExp(src).test(e.textContent.trim()));
  return b ? { text: b.textContent.trim(), on: b.getAttribute('aria-pressed') === 'true', focused: document.activeElement === b } : null;
}, PILL, WORDS.source);
const pillIs = (page, text, on) => page.waitFor((sel, text, on) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  return [...(route?.querySelectorAll(sel) || [])].some((e) => e.textContent.trim() === text && e.getAttribute('aria-pressed') === String(on));
}, { what: `the pill "${text}" pressed=${on}`, timeout: 8000 }, PILL, text, on);

test('web watched: a movie\'s pill reads "Mark as watched" until it is on, then "Watched"; click, Enter and Space toggle it', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = movie(w, 1);
  const played = () => userData(w, 'alice', m).Played;
  assert(!played(), 'starts unwatched');
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  await pillIs(page, 'Mark as watched', false);

  // pointer: on
  await clickOn(page, PILL, /^Mark as watched$/);
  await pillIs(page, 'Watched', true);
  await until(() => played() === true, 'the server marks it played');

  // keyboard: Enter turns it off again, the same button keeps the focus
  await page.eval((sel) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    [...route.querySelectorAll(sel)].find((e) => e.textContent.trim() === 'Watched').focus();
  }, PILL);
  await webKey(page, 'Enter');
  await pillIs(page, 'Mark as watched', false);
  await until(() => played() === false, 'the server un-marks it');
  assert.deepEqual(await pill(page), { text: 'Mark as watched', on: false, focused: true }, 'the button was not recreated under the focus');

  // keyboard: Space turns it on
  await webKey(page, 'Space');
  await pillIs(page, 'Watched', true);
  await until(() => played() === true, 'the server marks it played again');
  assert.equal((await pill(page)).focused, true);
});

test('web watched: a show\'s pill carries the same words for its state', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const pk = series(srv.world, 'Paper Kingdom');
  await bootWeb(t, { path: '/show/' + pk.Id });
  await waitRoute(page, 'detail', { h1: pk.Name });
  await pillIs(page, 'Mark as watched', false);
});
