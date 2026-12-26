/* Phone: held upright, Home's hero and a title's page open on key art — one of
 * TMDB's posters without lettering, which Jellyfin lists (/Items/{id}/RemoteImages)
 * — and light the page in its colour (phone/src/lib/keyart.svelte.js). Which one
 * is weighed once per title and remembered; without one, or when anything on the
 * way fails, the backdrop stands there as before. */
import { test, assert } from '../lib/runner.mjs';
import { movie, setPosition } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn, topHas } from '../lib/phone.mjs';

const LIST = /\/RemoteImages$/;
const poster = (srv, name, more = {}) => ({ ProviderName: 'TheMovieDb', Type: 'Primary', RatingType: 'Score', Url: `${srv.urls.tmdb}/t/p/original/${name}.jpg`, Width: 2000, Height: 3000, CommunityRating: 5, VoteCount: 2, Language: null, ...more });
/* not the newest: Home's hero has asked for those already */
const older = (srv) => srv.world.list('Movie').sort((a, b) => (a.DateCreated < b.DateCreated ? 1 : -1)).slice(20);
const shown = (srv) => srv.requests({ origin: 'tmdb' }).map((r) => r.path.replace('/t/p/', '').replace('.jpg', ''));
const thumbs = (srv) => shown(srv).filter((p) => p.startsWith('w92/')).sort();

/* the shown page's hero: the picture in it, its place, and the page's light */
const hero = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
  const h = route.querySelector('.detail__hero');
  const img = h?.querySelector('.art > img');
  const b = h?.getBoundingClientRect();
  return h && { src: (img?.complete && img.naturalWidth && img.currentSrc) || '', top: b.top, w: b.width, h: Math.round(b.height), light: route.style.getPropertyValue('--tint') };
});
async function open(page, name) {
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + name));
  await topHas(page, '.detail__body > .btn--primary');
}
async function back(page) {
  await tapIn(page, '.iconbtn', /^Back/);
  await topHas(page, '.lib__grid');
}
const untilSrc = (page, re) => page.waitFor((src) => {
  const i = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.detail__hero .art > img');
  return i?.complete && i.naturalWidth && new RegExp(src).test(i.currentSrc) && !document.querySelector('.zoom-art');
}, { what: 'the picture ' + re, timeout: 10000 }, re.source);

test('phone key art: a title’s page opens on the best poster without lettering, as wide as the screen, and asks only once', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const it = movie(srv.world, 0);
  it.RemoteImages = [
    poster(srv, 'lettered', { Language: 'en', VoteCount: 90, CommunityRating: 9 }),
    poster(srv, 'wide', { Width: 3000, Height: 2000, VoteCount: 80 }),
    poster(srv, 'tiny', { Width: 500, Height: 750, VoteCount: 70 }),
    poster(srv, 'meh'),
    poster(srv, 'liked', { VoteCount: 8, CommunityRating: 8 }),
    poster(srv, 'other', { ProviderName: 'The Open Movie Database' })
  ];
  await bootPhone(t);
  await openTab(page, 'Movies');
  await open(page, it.Name);
  await untilSrc(page, /liked/);
  assert.deepEqual(thumbs(srv), ['w92/liked', 'w92/meh'], 'weighed: upright, sharp enough, without lettering, TMDB’s');
  const h = await hero(page);
  assert.equal(h.src.replace(srv.urls.tmdb, ''), '/t/p/w1280/liked.jpg', 'at the width of a 3x screen');
  assert(h.top === 0 && Math.abs(h.h - h.w * 1.5) <= 1, 'two by three, from edge to edge: ' + JSON.stringify(h));
  assert.match(h.light, /^rgb\(/, 'and it lights the page');

  // again: remembered with its colour, nothing is asked or weighed
  await back(page);
  const asked = srv.requests({ origin: 'jf', path: LIST }).length;
  const weighed = thumbs(srv).length;
  await open(page, it.Name);
  await untilSrc(page, /liked/);
  assert.equal((await hero(page)).light, h.light);
  await page.reload();
  await openTab(page, 'Movies');
  await open(page, it.Name);
  await untilSrc(page, /liked/);
  assert.equal((await hero(page)).light, h.light, 'after a restart too');
  assert.equal(srv.requests({ origin: 'jf', path: LIST }).filter((r) => r.path.includes(it.Id)).length, 1);
  assert(asked > 0 && thumbs(srv).length === weighed);
});

test('phone key art: while the picture is on its way nothing stands in its place, no empty frame either', { app: 'phone' }, async (t) => {
  const { page, srv } = t;
  const it = older(srv)[0];
  it.RemoteImages = [poster(srv, 'one')];
  await bootPhone(t);
  await openTab(page, 'Movies');
  srv.fault({ origin: 'tmdb', path: /\/w1280\// }, { delay: 1500 });
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + it.Name));
  // browsers outline an <img> without a source, Chrome with a broken-picture sign
  const drawn = await page.waitFor(() => {
    const i = document.querySelector('.detail__hero--tall .art > img:not([src])');
    return i && { seen: i.checkVisibility({ visibilityProperty: true }) };
  }, { what: 'the picture on its way' });
  assert.equal(drawn.seen, false);
  await untilSrc(page, /one/);
  assert.equal(await page.eval(() => document.querySelector('.detail__hero--tall .art > img').checkVisibility({ visibilityProperty: true })), true);
});

test('phone key art: without one, with a server that can’t say, or with a picture that doesn’t load, the backdrop stands there', { app: 'phone', timeout: 60000, allowErrors: [/status of (404|500) /] }, async (t) => {
  const { page, srv } = t;
  const [none, fails, gone] = older(srv);
  fails.RemoteImages = [poster(srv, 'fine')];
  gone.RemoteImages = [poster(srv, 'half')];
  await bootPhone(t);
  await openTab(page, 'Movies');
  await open(page, none.Name);
  await untilSrc(page, /\/Images\/Backdrop/);
  const wide = await hero(page);
  assert(wide.h < wide.w, 'lower than an upright picture: ' + JSON.stringify(wide));
  await back(page);

  const down = srv.fault({ origin: 'jf', path: LIST }, { status: 500 });
  await open(page, fails.Name);
  await untilSrc(page, /\/Images\/Backdrop/);
  await back(page);
  down.remove();
  await open(page, fails.Name);
  await untilSrc(page, /\/Images\/Backdrop/); // the page holds still; the next visit has it
  await page.waitFor(() => (localStorage['reel.keyart'] || '').includes('fine'), { what: 'the answer kept' });
  await back(page);
  await open(page, fails.Name);
  await untilSrc(page, /fine/);
  await back(page);

  // weighed, but the picture itself never comes
  const cut = srv.fault({ origin: 'tmdb', path: /\/w1280\/half/ }, { status: 404 });
  await open(page, gone.Name);
  await untilSrc(page, /\/Images\/Backdrop/);
  assert(cut.hits > 0, 'it was asked for');
});

test('phone key art: an answer that takes too long leaves the backdrop alone while the page is up, and is there on the next visit', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const it = older(srv)[0];
  it.RemoteImages = [poster(srv, 'slow')];
  await bootPhone(t);
  await openTab(page, 'Movies');
  srv.fault({ origin: 'jf', path: LIST }, { delay: 3200 }, 1);
  await open(page, it.Name);
  await untilSrc(page, /\/Images\/Backdrop/);
  await page.waitFor(() => (localStorage['reel.keyart'] || '').includes('slow'), { what: 'the answer kept' });
  await page.frames(3);
  assert.match((await hero(page)).src, /\/Images\/Backdrop/);
  await back(page);
  await open(page, it.Name);
  await untilSrc(page, /slow/);
  assert.equal(srv.requests({ origin: 'jf', path: LIST }).filter((r) => r.path.includes(it.Id)).length, 1);
});

test('phone key art: Home’s hero wears an episode’s show’s; a tap on the picture opens the show, and the picture stays where it is', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = w.list('Series')[0];
  show.RemoteImages = [poster(srv, 'show')];
  setPosition(w, 'alice', w.list('Episode').find((e) => e.SeriesId === show.Id), 600, { agoMs: 1000 });
  await bootPhone(t);
  const at = await page.waitFor(() => {
    const m = document.querySelector('.homehero__media[data-role="base"]');
    const i = m?.querySelector('img');
    const b = i?.getBoundingClientRect();
    return i?.complete && i.naturalWidth && /\/show\.jpg/.test(i.src) && m.__r === 1 && { x: b.x, y: b.y, w: b.width, src: i.src };
  }, { what: 'the show’s picture on Home', timeout: 10000 });
  await page.tap(196, 220);
  await topHas(page, '.detail__body > .btn--primary');
  await untilSrc(page, /show/);
  const p = await page.eval(() => {
    const r = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const i = r.querySelector('.detail__hero .art > img');
    const b = i.getBoundingClientRect();
    return { name: r.querySelector('h1').textContent, x: b.x, y: b.y, w: b.width, src: i.currentSrc };
  });
  assert.equal(p.name, show.Name);
  assert.deepEqual({ x: p.x, y: p.y, w: p.w, src: p.src }, at, 'the same picture in the same place');
});
