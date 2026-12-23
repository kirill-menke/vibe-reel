/* TV: hold OK on a library tile opens its menu (tilemenu.svelte.js,
 * TileMenu.svelte) — Home's Continue Watching / Next Up / Recently Added rails
 * and the Movies / Shows grids. It is modal, Back closes it onto the tile, and
 * whatever it starts comes back to that tile: never to a detail page the user
 * did not open. Removing a tile from Home is 22-tv-home-hide. */
import { test, assert } from '../lib/runner.mjs';
import { bootTv, waitFocus, focused, steer, screen, checkFocusInvariants } from '../lib/tv.mjs';
import { homeReady, startAndPlay, exitWithBack, until, aliceOf, epOf } from '../lib/player.mjs';
import { movie, setPosition } from '../lib/world.mjs';

const rows = (page) => page.eval(() => [...document.querySelectorAll('#tile-menu .tmrow')].map((r) => [r.dataset.focus, r.textContent.trim()]));
const menuUp = (page) => page.eval(() => !!document.getElementById('tile-menu'));
const railKeys = (page, title) =>
  page.eval((title) => {
    const r = [...document.querySelectorAll('.screen.home .rails .rail')].find((r) => r.querySelector('h2')?.textContent.trim() === title);
    return r ? [...r.querySelectorAll('.strip .focus')].map((e) => e.dataset.focus) : null;
  }, title);
const toast = (page, re) => page.waitFor((re) => new RegExp(re).test(document.querySelector('#toast.show')?.textContent || ''), { what: 'toast ' + re, timeout: 4000 }, re.source);
const played = (srv, id) => srv.requests({ origin: 'jf', path: '/UserPlayedItems/' + id }).map((e) => e.method);

/* hold OK on the focused tile; focus lands on the first row */
async function openMenu(page, first = 'tm-play') {
  await page.hold('OK', 700);
  await waitFocus(page, first, 3000);
}

async function openGrid(t, tab) {
  const { page } = t;
  await bootTv(t);
  await waitFocus(page, 'tab-home');
  await steer(page, 'tab-' + tab, { settle: 120 });
  await page.key('OK', { settle: 250 });
  await page.waitFor(() => document.querySelectorAll('.screen .grid .tile').length >= 6, { what: tab + ' grid', timeout: 10000 });
}

test('tv tile menu: Next Up — modal, Back closes it onto the tile; Go to show opens the series and Back returns to the tile', { fast: true, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nu = epOf(w, 'Paper Kingdom', 2, 1);
  const key = 'tile-' + nu.Id;
  await homeReady(t);
  await steer(page, key, { settle: 300 });
  await openMenu(page);
  assert.deepEqual(await rows(page), [
    ['tm-play', 'Play'],
    ['tm-show', 'Go to show'],
    ['tm-watched', 'Mark watched'],
    ['tm-remove', 'Remove from Next Up']
  ]);
  assert.deepEqual(await page.eval(() => [document.querySelector('.tmt').textContent, document.querySelector('.tms').textContent]), ['Paper Kingdom', `S2:E1 · ${nu.Name}`]);
  assert.deepEqual(await checkFocusInvariants(page), [], 'focus invariants in the menu');
  const box = await page.eval(() => {
    const m = document.getElementById('tile-menu').getBoundingClientRect(), p = document.querySelector('.tile.menued .poster').getBoundingClientRect();
    return { inside: m.left >= 0 && m.top >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, clear: m.left >= p.right || m.right <= p.left };
  });
  assert.deepEqual(box, { inside: true, clear: true }, 'on screen, beside the poster');

  // modal: no arrow leaves it
  for (const k of ['Left', 'Right', 'Up']) await page.key(k);
  assert.equal(await focused(page), 'tm-play');
  await page.key('Back', { settle: 150 });
  assert(!(await menuUp(page)), 'Back closed the menu');
  assert.equal(await focused(page), key, 'focus back on the tile');
  assert(!(await page.eval(() => !!document.querySelector('.menued'))), 'the tile dropped its menu look');

  await openMenu(page);
  await steer(page, 'tm-show');
  await page.key('OK', { settle: 300 });
  await page.waitFor(() => document.querySelector('.screen .seasonrow'), { what: 'the series page', timeout: 8000 });
  assert.equal(await page.eval(() => document.querySelector('.screen .hero .title').textContent), 'Paper Kingdom');
  await waitFocus(page, 'play', 8000);
  await page.key('Back', { settle: 300 });
  await waitFocus(page, key, 8000);
  assert((await screen(page)).screen.startsWith('home'), 'Back returned to Home, on the tile');
});

test('tv tile menu: Continue Watching — Mark watched takes the title off the rail, focus goes next door; Start over plays from 0 and Back returns to the tile', { fast: false, timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const done = w.list('Movie')[5], movie = w.list('Movie')[2];
  const key = 'tile-' + movie.Id;
  await homeReady(t);
  assert.deepEqual((await railKeys(page, 'Continue Watching')).slice(1), [key, 'tile-' + done.Id], 'the two movies end the rail');
  await steer(page, 'tile-' + done.Id, { settle: 300 });
  await openMenu(page);
  assert.deepEqual((await rows(page)).map((r) => r[0]), ['tm-play', 'tm-restart', 'tm-info', 'tm-watched', 'tm-remove']);
  await steer(page, 'tm-watched');
  await page.key('OK', { settle: 0 });
  await toast(page, new RegExp(`“${done.Name}” marked watched`));
  // the fake doesn't hide watched titles from Latest: the movie moves to Recently Added, and focus must not follow it
  await waitFocus(page, key, 5000);
  assert(!(await railKeys(page, 'Continue Watching')).includes('tile-' + done.Id), 'the movie left Continue Watching');
  assert.deepEqual(played(srv, done.Id), ['POST'], 'one POST /UserPlayedItems');
  assert(w.userData.get(aliceOf(w).Id + ':' + done.Id).Played, 'server: watched');
  assert.deepEqual(await checkFocusInvariants(page, { dupOk: ['tile-'] }), [], 'focus invariants after the repaint');

  await openMenu(page);
  assert.match((await rows(page))[0][1], /^Resume · \d+:\d\d/);
  await steer(page, 'tm-restart');
  const { s0 } = await startAndPlay(t, movie, { resumeSec: 0 });
  await exitWithBack(t, s0);
  // a few seconds in is no resume point: the movie is off Continue Watching, its tile now on Recently Added
  await waitFocus(page, key, 10000);
  assert((await screen(page)).screen.startsWith('home'), 'back on Home');
});

test('tv tile menu: Next Up — Mark watched moves the show on, focus lands on its next episode', { fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const e1 = epOf(w, 'Paper Kingdom', 2, 1), e2 = epOf(w, 'Paper Kingdom', 2, 2);
  await homeReady(t);
  await steer(page, 'tile-' + e1.Id, { settle: 300 });
  await openMenu(page);
  await steer(page, 'tm-watched');
  await page.key('OK', { settle: 0 });
  await toast(page, /S2:E1 marked watched/);
  await waitFocus(page, 'tile-' + e2.Id, 5000);
  assert((await railKeys(page, 'Next Up')).includes('tile-' + e2.Id), 'S2E2 is up next');
});

test('tv tile menu: Movies grid — a tap still opens the page; Trailer only where there is one, Play and Trailer return to the tile, Mark watched ticks it', { fast: false, timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  assert(srv.media.trailer, 'fixture trailer HLS (ffmpeg): ' + (srv.media.error || 'missing'));
  const [withTrailer, plain] = w.list('Movie');
  w.ml.trailers.set(/v=([\w-]{11})/.exec(withTrailer.RemoteTrailers[0].Url)[1], {});
  await openGrid(t, 'movies');

  await steer(page, 'tile-' + plain.Id, { settle: 200 });
  await openMenu(page);
  await until(() => srv.requests({ origin: 'jf', path: '/Items/' + plain.Id }).some((e) => e.status === 200), 'the item was read for its trailers');
  await page.frames(10);
  assert.deepEqual(await rows(page), [['tm-play', 'Play'], ['tm-watched', 'Mark watched']], 'no Trailer row for a movie without one');
  const { s0 } = await startAndPlay(t, plain);
  await exitWithBack(t, s0);
  await waitFocus(page, 'tile-' + plain.Id, 10000);
  assert(await page.eval(() => !!document.querySelector('.screen .grid') && !document.querySelector('.screen .hero')), 'Back returned to the grid, not to a detail page');

  await openMenu(page);
  await steer(page, 'tm-watched');
  await page.key('OK', { settle: 0 });
  await toast(page, new RegExp(`“${plain.Name}” marked watched`));
  await page.waitFor((k) => document.querySelector(`.grid [data-focus="${k}"] .watched-dot`), { what: 'the ✓ on the tile', timeout: 4000 }, 'tile-' + plain.Id);
  await openMenu(page);
  assert((await rows(page)).some((r) => r[1] === 'Mark unwatched'), 'the row now offers the way back');
  await page.key('Back', { settle: 100 });

  await steer(page, 'tile-' + withTrailer.Id, { settle: 200 });
  await openMenu(page);
  await page.waitFor(() => document.querySelector('[data-focus="tm-trailer"]'), { what: 'Trailer row', timeout: 4000 });
  await steer(page, 'tm-trailer');
  await page.key('OK', { settle: 0 });
  await page.waitFor(() => {
    const v = document.querySelector('#video-layer video');
    return v && !document.getElementById('video-layer').hidden && v.currentTime > 1;
  }, { what: 'the trailer plays', timeout: 20000 });
  for (let i = 0; i < 3 && (await screen(page)).player; i++) await page.key('Back', { settle: 300 });
  await waitFocus(page, 'tile-' + withTrailer.Id, 5000);
  assert.deepEqual(await checkFocusInvariants(page), [], 'focus invariants on the grid');

  await page.key('OK', { settle: 300 });
  await waitFocus(page, 'play', 10000);
  assert.equal(await page.eval(() => document.querySelector('.screen .hero .title')?.textContent.trim()), withTrailer.Name, 'a tap opens the detail page');
});

test('tv tile menu: Shows grid — Play next episode starts it and returns to the grid; Mark all watched wants a second OK, which a held one is not', { fast: false, timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = w.byName('Series', 'Paper Kingdom');
  const next = epOf(w, 'Paper Kingdom', 2, 1);
  const key = 'tile-' + show.Id;
  await openGrid(t, 'shows');
  await steer(page, key, { settle: 200 });
  await openMenu(page);
  assert.deepEqual((await rows(page)).slice(0, 2), [['tm-play', 'Play next episode'], ['tm-watched', 'Mark all watched']]);
  const { s0 } = await startAndPlay(t, next);
  await exitWithBack(t, s0);
  await waitFocus(page, key, 10000);
  assert(await page.eval(() => !!document.querySelector('.screen .grid')), 'back on the Shows grid');

  await openMenu(page);
  await steer(page, 'tm-watched');
  await page.hold('OK', 700);
  assert.equal(await page.eval(() => document.querySelector('[data-focus="tm-watched"]')?.textContent.trim()), 'Press OK again to confirm');
  assert.deepEqual(played(srv, show.Id), [], 'a held OK confirms nothing');
  // leaving the row takes the question back
  await page.key('Up');
  await page.key('Down');
  assert.equal(await page.eval(() => document.querySelector('[data-focus="tm-watched"]').textContent.trim()), 'Mark all watched');
  await page.key('OK');
  await page.key('OK', { settle: 0 });
  await toast(page, /“Paper Kingdom” marked watched/);
  assert.deepEqual(played(srv, show.Id), ['POST']);
  await page.waitFor((k) => document.querySelector(`.grid [data-focus="${k}"] .watched-dot`), { what: '✓ instead of the count', timeout: 4000 }, key);
  // nothing left to watch: no Play row
  await openMenu(page, 'tm-watched');
  assert.equal((await rows(page))[0][1], 'Mark all unwatched');
});

test('tv tile menu: a watched movie someone is watching again offers Resume, as its page does', { fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 1);
  setPosition(srv.world, 'alice', m, 600, { played: true });
  await openGrid(t, 'movies');
  await steer(page, 'tile-' + m.Id, { settle: 200 });
  await openMenu(page);
  assert.deepEqual((await rows(page)).slice(0, 3).map((r) => r[1]), ['Resume · 10:00', 'Start over', 'Mark unwatched']);
});

test('tv tile menu: a failed start says so and leaves the user on the tile', { fast: false, timeout: 60000, allowErrors: [/status of 500 .*\/Items\//] }, async (t) => {
  const { page, srv } = t;
  const m = srv.world.list('Movie')[1];
  srv.fault({ origin: 'jf', method: 'GET', path: '/Items/' + m.Id }, { status: 500, text: 'boom' });
  await openGrid(t, 'movies');
  await steer(page, 'tile-' + m.Id, { settle: 200 });
  await openMenu(page);
  await page.key('OK', { settle: 0 });
  await toast(page, new RegExp(`Couldn’t start “${m.Name}”`));
  assert(!(await screen(page)).player, 'no player');
  assert.equal(await focused(page), 'tile-' + m.Id);
});
