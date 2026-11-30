/* Phone: a movie or episode page says on its gold button when the title ends
 * if it is pressed now ("Play · ends 22:41", "Resume · ends 21:58" counted
 * from the spot Resume starts at), at Normal speed. The meta line and the
 * resume line stay as they were (phone/src/screens/MovieDetail.svelte
 * `btnEnds`). The time moves on when its minute turns while the page is the
 * shown one; a page with another pushed over it is not updated and catches
 * up when it is shown again.
 * UI-agnostic: the button's, meta line's and resume line's text, against the
 * page's own clock. */
import { test, assert } from '../lib/runner.mjs';
import { movie, userData } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn, topHas } from '../lib/phone.mjs';
import { sleep } from '../lib/page.mjs';

const TICKS = 10_000_000;

/* a detail page's gold button (its text, whether it fits, and how far the
 * vertical centre of 'Play'/'Resume' is from the play icon's: the text's own
 * box through a Range, since the label span is centred by flex even when a
 * taller line box pushes its text up), meta parts and resume line; `key`
 * picks a route (also a hidden one), else the shown top */
const head = (page, key = null) => page.eval((key) => {
  const route = key ? document.querySelector(`.route[data-key="${key}"]`) : [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
  const btn = route?.querySelector('.detail__body > .btn--primary');
  const meta = route?.querySelector('.detail__head .meta');
  const mid = (b) => (b ? b.top + b.height / 2 : NaN);
  const word = document.createRange();
  const first = btn?.querySelector(':scope > span')?.firstChild;
  if (first) word.selectNodeContents(first);
  return {
    button: btn?.textContent.replace(/\s+/g, ' ').trim() ?? null,
    fits: !!btn && btn.scrollWidth <= btn.clientWidth,
    offset: Math.abs(mid(btn?.querySelector(':scope > svg.i')?.getBoundingClientRect()) - (first ? mid(word.getBoundingClientRect()) : NaN)),
    parts: [...(meta?.querySelectorAll(':scope > span:not(.meta__rating):not(.meta__cert)') || [])].map((s) => s.textContent.trim()),
    resume: route?.querySelector('.detail__resume > span')?.textContent.trim() ?? null
  };
}, key);
/* the minute of the day `sec` from the page's now */
const minuteIn = (page, sec) => page.eval((s) => {
  const d = new Date(Date.now() + s * 1000);
  return d.getHours() * 60 + d.getMinutes();
}, sec);
const minuteOf = (s) => {
  const m = / · ends (\d\d):(\d\d)$/.exec(s || '');
  return m ? +m[1] * 60 + +m[2] : NaN;
};
/* how far apart two minutes of the day lie on a clock face */
const apart = (a, b) => Math.min((((a - b) % 1440) + 1440) % 1440, (((b - a) % 1440) + 1440) % 1440);

/* the page's clock set to second 45 of its minute when each document starts,
 * so a whole-minute runtime's end turns 15 s after the page opens */
const AT_45 = '(() => { const real = Date.now; const shift = (((45000 - (real() % 60000)) % 60000) + 60000) % 60000; Date.now = () => real() + shift; })();';

async function openMovie(t, name) {
  const { page } = t;
  await openTab(page, 'Movies');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + name));
  const key = await topHas(page, '.detail__body > .btn--primary');
  assert.equal((await page.eval(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.detail__title')?.textContent.trim())), name);
  return key;
}

test('phone ends at: a movie not started reads "Play · ends HH:MM", now plus its runtime, and the time moves on when its minute turns', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 'The Silent Harbor');
  const run = m.RunTimeTicks / TICKS;
  assert.equal(run % 60, 0, 'a whole-minute runtime: ' + run);
  await page.s.send('Page.addScriptToEvaluateOnNewDocument', { source: AT_45 });
  await bootPhone(t);
  await openMovie(t, m.Name);

  const one = await head(page);
  assert.match(one.button, /^Play · ends \d\d:\d\d$/, 'the end on the button');
  assert(one.fits, 'the button\'s text is not cut');
  assert(one.offset <= 1, 'the label is level with the play icon: ' + one.offset + ' px apart');
  assert(apart(minuteOf(one.button), await minuteIn(page, run)) <= 1, 'now + 1 h 20 min: ' + one.button);
  assert.equal(one.resume, null, 'no resume line');
  assert.equal(one.parts[1], '1 h 20 min', 'the runtime stays: ' + JSON.stringify(one.parts));
  assert(!one.parts.some((p) => /ends/.test(p)), 'no end in the meta line: ' + JSON.stringify(one.parts));

  // shown: the minute turns on the button
  await page.waitFor((was) => {
    const b = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1)?.querySelector('.detail__body > .btn--primary');
    const s = b?.textContent.replace(/\s+/g, ' ').trim();
    return !!s && s !== was;
  }, { what: 'the end time moved on', timeout: 25000, interval: 250 }, one.button);
  const two = await head(page);
  assert.equal(apart(minuteOf(two.button), minuteOf(one.button)), 1, 'one minute later: ' + one.button + ' → ' + two.button);
  assert.equal(minuteOf(two.button), await minuteIn(page, run), 'the page\'s now + the runtime');
});

test('phone ends at: a page with another pushed over it is not updated while hidden and catches up when shown again', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 'The Silent Harbor');
  const run = m.RunTimeTicks / TICKS;
  await page.s.send('Page.addScriptToEvaluateOnNewDocument', { source: AT_45 });
  await bootPhone(t);
  const key = await openMovie(t, m.Name);
  const one = await head(page);
  assert.match(one.button, /^Play · ends \d\d:\d\d$/);

  // a title from More Like This pushed over it (pushed pages have no tab bar)
  await tapIn(page, 'section[aria-label="More Like This"] .tile[role="button"]', /./);
  await page.waitFor((key) => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return !!top && top.dataset.key !== key && !document.querySelector('.zoom-art');
  }, { what: 'another page on top', timeout: 10000 }, key);
  const at = await page.eval(() => Math.floor(Date.now() / 60000));
  assert.equal(apart(minuteOf(one.button), await minuteIn(page, run)), 0, 'pushed before the minute turned');
  await page.waitFor((at) => Math.floor(Date.now() / 60000) > at, { what: 'the minute turned', timeout: 25000, interval: 100 }, at);
  await sleep(400);
  assert.equal((await head(page, key)).button, one.button, 'the hidden page keeps its time');

  await tapIn(page, '.iconbtn', /^Back/);
  await page.waitFor((key, was) => {
    const s = document.querySelector(`.route[data-key="${key}"] .detail__body > .btn--primary`)?.textContent.replace(/\s+/g, ' ').trim();
    return !!s && s !== was;
  }, { what: 'the page caught up', timeout: 2000, interval: 50 }, key, one.button);
  const two = await head(page, key);
  assert.equal(apart(minuteOf(two.button), minuteOf(one.button)), 1, 'one minute later: ' + one.button + ' → ' + two.button);
  assert.equal(minuteOf(two.button), await minuteIn(page, run), 'shown again: now + the runtime');
});

test('phone ends at: a movie in progress reads "Resume · ends HH:MM" from where Resume starts; its resume line keeps the time left; marked watched, the button takes the full runtime', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 'Northern Harbor');
  await bootPhone(t);
  await openMovie(t, m.Name);
  await page.waitFor(() => !!document.querySelector('.detail__resume > span'), { what: 'the resume line' });

  const one = await head(page);
  assert.match(one.button, /^Resume · ends \d\d:\d\d$/, 'the end on Resume');
  assert(one.fits, 'the button\'s text is not cut');
  assert(one.offset <= 1, 'the label is level with the play icon: ' + one.offset + ' px apart');
  assert.equal(one.resume, '1 h 4 min left', 'the resume line as before');
  assert(!one.parts.some((p) => /ends/.test(p)), 'no end in the meta line: ' + JSON.stringify(one.parts));
  const pos = userData(srv.world, 'alice', m).PlaybackPositionTicks / TICKS;
  const left = m.RunTimeTicks / TICKS - Math.floor(pos);
  assert(apart(minuteOf(one.button), await minuteIn(page, left)) <= 1, 'now + what is left: ' + one.button);

  await tapIn(page, 'button.action', /^Mark as watched$/);
  await page.waitFor(() => !document.querySelector('.detail__resume'), { what: 'the resume line gone' });
  const two = await head(page);
  assert.match(two.button, /^Play · ends \d\d:\d\d$/, 'Play with its end');
  assert(apart(minuteOf(two.button), await minuteIn(page, m.RunTimeTicks / TICKS)) <= 1, 'now + the whole runtime: ' + two.button);
});
