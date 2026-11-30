/* Desktop web client: a movie or episode page says when the title ends if the
 * gold button is pressed now (phone/src/screens/MovieDetail.svelte, the
 * `__WEB__` branch of `ends`): "ends 22:41" closes the meta line of a title
 * not started; a title in progress keeps the plain runtime there and its
 * resume line reads "1 h 4 min left · ends 21:58", counted from the spot
 * Resume starts at. The time moves on when its minute turns.
 * UI-agnostic: the meta line's parts and the resume line's text, against the
 * page's own clock. */
import { test, assert } from '../lib/runner.mjs';
import { movie, ep, userData } from '../lib/world.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

const TICKS = 10_000_000;
const ENDS = /^ends (\d\d):(\d\d)$/;

/* the shown page's meta parts and resume line */
const head = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const meta = route?.querySelector('.detail__head .meta');
  return {
    parts: [...(meta?.querySelectorAll(':scope > span:not(.meta__rating):not(.meta__cert)') || [])].map((s) => s.textContent.trim()),
    resume: route?.querySelector('.detail__resume > span')?.textContent.trim() ?? null
  };
});
/* the minute of the day `sec` from the page's now */
const minuteIn = (page, sec) => page.eval((s) => {
  const d = new Date(Date.now() + s * 1000);
  return d.getHours() * 60 + d.getMinutes();
}, sec);
const minuteOf = (s) => {
  const m = / ?ends (\d\d):(\d\d)$/.exec(s || '');
  return m ? +m[1] * 60 + +m[2] : NaN;
};
/* how far apart two minutes of the day lie on a clock face */
const apart = (a, b) => Math.min((((a - b) % 1440) + 1440) % 1440, (((b - a) % 1440) + 1440) % 1440);

/* the page's clock set to second 45 of its minute when each document starts,
 * so a whole-minute runtime's end turns 15 s after the page opens */
const AT_45 = '(() => { const real = Date.now; const shift = (((45000 - (real() % 60000)) % 60000) + 60000) % 60000; Date.now = () => real() + shift; })();';

test('web ends at: a movie not started ends its meta line with "ends HH:MM", now plus its runtime, and the time moves on when its minute turns', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 'The Silent Harbor');
  const run = m.RunTimeTicks / TICKS;
  assert.equal(run % 60, 0, 'a whole-minute runtime: ' + run);
  await page.s.send('Page.addScriptToEvaluateOnNewDocument', { source: AT_45 });
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  await page.waitFor(() => !!document.querySelector('.detail__head .meta'), { what: 'the meta line' });

  const one = await head(page);
  assert.equal(one.resume, null, 'no resume line');
  assert.equal(one.parts[1], '1 h 20 min', 'the runtime stays: ' + JSON.stringify(one.parts));
  assert.match(one.parts[2], ENDS, 'the end after the runtime: ' + JSON.stringify(one.parts));
  assert(apart(minuteOf(one.parts[2]), await minuteIn(page, run)) <= 1, 'now + 1 h 20 min: ' + one.parts[2]);

  await page.waitFor((was) => {
    const meta = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility())?.querySelector('.detail__head .meta');
    return [...(meta?.querySelectorAll(':scope > span') || [])].some((s) => /^ends /.test(s.textContent.trim()) && s.textContent.trim() !== was);
  }, { what: 'the end time moved on', timeout: 25000, interval: 250 }, one.parts[2]);
  const two = await head(page);
  assert.equal(apart(minuteOf(two.parts[2]), minuteOf(one.parts[2])), 1, 'one minute later: ' + one.parts[2] + ' → ' + two.parts[2]);
  assert.equal(minuteOf(two.parts[2]), await minuteIn(page, run), 'the page\'s now + the runtime');
});

test('web ends at: a movie in progress says when it ends from where Resume starts, in its resume line; marked watched, the meta line takes the full runtime', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 'Northern Harbor');
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  await page.waitFor(() => !!document.querySelector('.detail__resume > span'), { what: 'the resume line' });

  const one = await head(page);
  assert.match(one.resume, /^1 h 4 min left · ends \d\d:\d\d$/, 'time left, then the end');
  assert(!one.parts.some((p) => /ends/.test(p)), 'no end in the meta line: ' + JSON.stringify(one.parts));
  const pos = userData(srv.world, 'alice', m).PlaybackPositionTicks / TICKS;
  const left = m.RunTimeTicks / TICKS - Math.floor(pos);
  assert(apart(minuteOf(one.resume), await minuteIn(page, left)) <= 1, 'now + what is left: ' + one.resume);

  await clickOn(page, '.actions button[aria-pressed]', /^Mark as watched$/);
  await page.waitFor(() => !document.querySelector('.detail__resume'), { what: 'the resume line gone' });
  const two = await head(page);
  const end = two.parts.find((p) => ENDS.test(p));
  assert(end, 'the meta line ends: ' + JSON.stringify(two.parts));
  assert(apart(minuteOf(end), await minuteIn(page, m.RunTimeTicks / TICKS)) <= 1, 'now + the whole runtime: ' + end);
});

test('web ends at: an episode page says when the episode ends', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const e = ep(srv.world, 'Northern Line', 1, 4);
  await bootWeb(t, { path: '/item/' + e.Id });
  await waitRoute(page, 'detail', { h1: e.Name });
  await page.waitFor(() => !!document.querySelector('.detail__head .meta'), { what: 'the meta line' });
  const { parts, resume } = await head(page);
  assert.equal(resume, null, 'not started');
  const end = parts.find((p) => ENDS.test(p));
  assert(end, 'the meta line ends: ' + JSON.stringify(parts));
  assert(apart(minuteOf(end), await minuteIn(page, e.RunTimeTicks / TICKS)) <= 1, 'now + the episode\'s runtime: ' + end);
});
