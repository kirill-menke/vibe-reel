/* TV: the Search button beside the bell, Home's Recently Added rail, the end
 * times (clock.svelte.js) and a show page's Cast / More Like This rails. */
import { test, assert } from '../lib/runner.mjs';
import { bootTv, waitFocus, focused, steer, screen, checkFocusInvariants } from '../lib/tv.mjs';
import { homeReady } from '../lib/player.mjs';
import { ep, movie } from '../lib/world.mjs';

/* "22:41" for `sec` of media from now, as the page's clock has it */
const endsIn = (page, sec) => page.eval((sec) => {
  const d = new Date(Date.now() + sec * 1000);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}, sec);
/* the text read between two looks at the clock, so a minute that turns in between passes */
async function assertEnds(page, read, sec, prefix) {
  const a = await endsIn(page, sec);
  const got = await read();
  const b = await endsIn(page, sec);
  assert([a, b].some((x) => got === prefix + 'ends ' + x), `${got} = ${prefix}ends ${a}`);
}

test('tv search button: OK beside the bell raises Search, Back returns to the button', { fast: true }, async (t) => {
  const { page } = t;
  await homeReady(t);
  await steer(page, 'nav-search', { settle: 120 });
  await page.key('OK', { settle: 350 });
  await waitFocus(page, 'q2');
  assert((await screen(page)).search, 'Search is up');
  await page.key('Back', { settle: 350 });
  await waitFocus(page, 'nav-search');
  assert.deepEqual(await checkFocusInvariants(page, { dupOk: ['tile-'] }), [], 'focus invariants');
});

test('tv recently added: movies and shows newest first, without a title already in Continue Watching; OK opens the page, Back returns to the tile; its hero has no Play', { fast: true, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  await homeReady(t);
  const keys = await page.eval(() => {
    const r = [...document.querySelectorAll('.screen.home .rails .rail')].find((r) => r.querySelector('h2').textContent.trim() === 'Recently Added');
    return [...r.querySelectorAll('.strip .focus')].map((e) => e.dataset.focus);
  });
  assert(keys.includes('tile-' + w.byName('Series', 'Northern Line').Id), 'a show is on it: ' + keys);
  assert(keys.includes('tile-' + movie(w, 0).Id), 'and the newest movie');
  for (const i of [2, 5]) assert(!keys.includes('tile-' + movie(w, i).Id), 'not a movie that is in Continue Watching');
  const q = Object.fromEntries(new URLSearchParams(srv.requests({ origin: 'jf', path: '/Items/Latest' })[0].search));
  assert.equal(q.IncludeItemTypes, 'Movie,Series');
  assert(!/MediaSources/.test(q.Fields), 'a poster rail does not ask for MediaSources');

  const m = movie(w, 0);
  await steer(page, 'tile-' + m.Id, { settle: 300 });
  await page.waitFor((n) => document.querySelector('.hero.home .info:not([inert]) .title')?.textContent === n, { what: 'the hero follows the tile', timeout: 4000 }, m.Name);
  assert(!(await page.eval(() => document.querySelector('.hero.home .info:not([inert]) [data-focus="hero-resume"]'))), 'no Play for a title whose OK opens the page');
  assert.match(await page.eval(() => document.querySelector('.hero.home .info:not([inert]) .metarow .ends').textContent), /^ends \d\d:\d\d$/);
  const hint = () => page.eval(() => [...document.querySelectorAll('.screen.home .rhint')].filter((e) => getComputedStyle(e).opacity === '1').map((e) => e.textContent));
  assert.deepEqual(await hint(), ['OK opens · Hold OK for options'], 'the rail in focus, and only that one, says what OK does');
  await page.key('OK', { settle: 300 });
  await waitFocus(page, 'play', 10000);
  await page.key('Back', { settle: 300 });
  await waitFocus(page, 'tile-' + m.Id, 8000);
  // back up at the top the hero is the title to continue again
  await page.key('Back', { settle: 500 });
  await waitFocus(page, 'tab-home');
  await page.waitFor(() => document.querySelector('.hero.home .info:not([inert]) .title')?.textContent === 'Northern Line', { what: 'the default hero', timeout: 4000 });
});

test('tv recently added: a failed Items/Latest leaves the rail out and nothing else', { fast: false, allowErrors: [/status of 500 .*\/Items\/Latest/] }, async (t) => {
  const { page, srv } = t;
  srv.fault({ origin: 'jf', path: '/Items/Latest' }, { status: 500, text: 'boom' });
  await bootTv(t);
  await waitFocus(page, 'tab-home');
  await page.waitFor(() => document.querySelectorAll('.screen.home .rails .rail').length >= 4, { what: 'the other rails', timeout: 10000 });
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.screen.home .rails h2')].map((h) => h.textContent.trim())), ['Continue Watching', 'Next Up', 'Trending · Shows', 'Trending · Movies']);
  await page.key('Down', { settle: 200 });
  await waitFocus(page, 'hero-resume');
});

test('tv end times: Home’s hero, a movie page and a show page say when the title ends', { fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = ep(w, 'Northern Line', 1, 3);
  const left = nl.RunTimeTicks / 1e7 - 1200;
  const leftText = Math.round(left / 60) + 'm left · ';
  await homeReady(t);
  await assertEnds(page, () => page.eval(() => document.querySelector('.hero-cta .endsline').textContent), left, leftText);

  await steer(page, 'tab-shows', { settle: 120 });
  await page.key('OK', { settle: 300 });
  await page.waitFor(() => document.querySelectorAll('.screen .grid .tile').length >= 6, { what: 'Shows grid', timeout: 8000 });
  await steer(page, 'tile-' + nl.SeriesId, { settle: 200 });
  await page.key('OK', { settle: 300 });
  await waitFocus(page, 'play', 10000);
  await assertEnds(page, () => page.eval(() => document.querySelector('.hero.series .endsline').textContent), left, leftText);

  await page.key('Back', { settle: 300 });
  await waitFocus(page, 'tile-' + nl.SeriesId, 8000);
  await steer(page, 'tab-movies', { settle: 120 });
  await page.key('OK', { settle: 300 });
  const m = movie(w, 1);
  await page.waitFor((k) => document.querySelector(`.grid [data-focus="${k}"]`), { what: 'Movies grid', timeout: 8000 }, 'tile-' + m.Id);
  await steer(page, 'tile-' + m.Id, { settle: 200 });
  await page.key('OK', { settle: 300 });
  await waitFocus(page, 'play', 10000);
  await assertEnds(page, () => page.eval(() => document.querySelector('.hero.movie .metarow .ends').textContent), m.RunTimeTicks / 1e7, '');
});

test('tv show page: ▼ off the last episode enters Cast, ▲ goes back to the episodes; Back from an actor and from a similar show lands on their tiles', { fast: false, timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const s = w.byName('Series', 'Northern Line');
  await bootTv(t);
  await waitFocus(page, 'tab-home');
  await steer(page, 'tab-shows', { settle: 120 });
  await page.key('OK', { settle: 300 });
  await page.waitFor(() => document.querySelectorAll('.screen .grid .tile').length >= 6, { what: 'Shows grid', timeout: 8000 });
  await steer(page, 'tile-' + s.Id, { settle: 200 });
  await page.key('OK', { settle: 300 });
  await waitFocus(page, 'play', 10000);
  await page.waitFor(() => document.querySelectorAll('.screen .page > .rail').length === 2, { what: 'Cast + More Like This', timeout: 6000 });
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.screen .page > .rail h2')].map((h) => h.textContent)), ['Cast', 'More Like This']);

  const last = await page.eval(() => [...document.querySelectorAll('.screen .tile.ep')].at(-1).dataset.focus);
  await steer(page, last, { settle: 120 });
  await page.key('Down', { settle: 400 });
  assert.match(await focused(page), /^cast-/, '▼ enters the cast');
  await page.key('Up', { settle: 400 });
  assert.match(await focused(page), /^ep-/, '▲ goes back to the episodes, not past them to the seasons');
  await page.key('Down', { settle: 400 });
  const actor = await focused(page);
  assert.match(actor, /^cast-/);
  await page.key('OK', { settle: 300 });
  await page.waitFor(() => document.querySelector('.screen .personhead'), { what: 'Person', timeout: 8000 });
  await page.waitFor(() => document.activeElement?.dataset.focus, { what: 'focus on Person', timeout: 8000 });
  await page.key('Back', { settle: 300 });
  await waitFocus(page, actor, 8000);
  const onScreen = () => page.eval(() => {
    const r = document.activeElement.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight;
  });
  assert(await onScreen(), 'and scrolled into view');

  await page.key('Down', { settle: 400 });
  const like = await focused(page);
  assert.match(like, /^tile-/);
  await page.key('OK', { settle: 300 });
  await page.waitFor((n) => document.querySelector('.screen .hero .title') && document.querySelector('.screen .hero .title').textContent !== n, { what: 'the similar show', timeout: 8000 }, s.Name);
  await waitFocus(page, 'play', 8000);
  await page.key('Back', { settle: 300 });
  await waitFocus(page, like, 8000);
  assert(await onScreen(), 'the similar show’s tile is in view');
  assert.deepEqual(await checkFocusInvariants(page), [], 'focus invariants');
});
