/* Home.svelte and Library.svelte as freshness / snapshot subscribers, mounted.
 *
 * CLAUDE.md: "onLibraryChange tells Home/Library what moved; they revalidate only
 * those rails/grids … A position-only change (someone watching on the TV)
 * refreshes Continue Watching, not the poster grids." And the Home snapshot:
 * "its four Jellyfin rail answers … go to localStorage['reel.homeSnap.<userId>']
 * after every live load; at the next start Home … paints before its first frame
 * … A snapshot item has no MediaSources — a Continue Watching / Next Up / hero
 * start waits for the live item (playLive())."
 *
 * The screens are mounted with svelte's mount() into happy-dom against a fake
 * Jellyfin (mockFetch); the freshness markers are the same fake library as in
 * freshness.test.js, driven by the fake clock. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import path from 'node:path';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';
import { useClock } from '../helpers/time.js';
import { readJSON } from '../helpers/storage.js';
import { movie, episode, series } from '../helpers/media.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SEC = 1000;

let added = [];
const origAdd = new Map();
function captureListeners(...targets) {
  for (const t of targets) {
    if (origAdd.has(t)) continue;
    const orig = t.addEventListener;
    origAdd.set(t, orig);
    t.addEventListener = function (type, fn, o) {
      added.push([t, type, fn, o]);
      return orig.call(this, type, fn, o);
    };
  }
}

let comp = null;
afterEach(() => {
  try {
    if (comp) m.svelte.unmount(comp);
  } catch {}
  comp = null;
  for (const [t, type, fn, o] of added) t.removeEventListener(type, fn, o);
  added = [];
  for (const [t, orig] of origAdd) t.addEventListener = orig;
  origAdd.clear();
  document.body.innerHTML = '';
  delete globalThis.IntersectionObserver;
});

/* ------------------------------------------------------------ fake server ---- */

let clock, net, m, srv;
const kindOf = (req) => new URLSearchParams(req.query).get('IncludeItemTypes');
const isMarker = (req) => req.path === '/Items' && new URLSearchParams(req.query).get('Limit') === '1' && new URLSearchParams(req.query).get('EnableImages') === 'false';

function library() {
  return {
    movie: { total: 10, top: 'm10' },
    tv: { total: 50, top: 'e50' },
    played: { Id: 'e7', Type: 'Episode', UserData: { Played: false, PlayCount: 0, PlaybackPositionTicks: 100, LastPlayedDate: '2026-01-01T10:00:00Z' } }
  };
}

function routes() {
  net.on('GET', isMarker, (req) => {
    const k = kindOf(req);
    if (k === 'Movie,Episode') return { Items: [structuredClone(srv.played)], TotalRecordCount: 99 };
    const s = k === 'Movie' ? srv.movie : srv.tv;
    return { Items: [{ Id: s.top }], TotalRecordCount: s.total };
  });
  net.on('GET', '/UserItems/Resume', () => ({ Items: srv.resume, TotalRecordCount: srv.resume.length }));
  net.on('GET', '/Shows/NextUp', () => ({ Items: srv.nextup, TotalRecordCount: srv.nextup.length }));
  net.on('GET', '/Items/Latest', (req) => (kindOf(req) === 'Movie' ? srv.latestMovies : srv.latestShows));
  net.on('GET', /\/api\/trending\?type=/, []);
  net.on('GET', '/Genres', { Items: [] });
  // the hero resolves its pick to a full item
  net.on('GET', (req) => /^\/Items\/[^/]+$/.test(req.path) && req.path !== '/Items/Latest', (req) => {
    const id = req.path.split('/')[2];
    return [...srv.resume, ...srv.nextup, ...srv.latestMovies, ...srv.latestShows].find((i) => i.Id === id) || net.status(404);
  });
  net.on('GET', (req) => req.path === '/Items' && !isMarker(req), (req) => ({ Items: kindOf(req) === 'Movie' ? srv.latestMovies : srv.latestShows, TotalRecordCount: 2 }));
}

async function setup({ storage = {}, hang = false } = {}) {
  clock = useClock();
  captureListeners(window, document);
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  m = await freshImport({
    storage,
    modules: {
      svelte: 'node_modules/svelte/src/index-client.js',
      Home: 'phone/src/screens/Home.svelte',
      Library: 'phone/src/screens/Library.svelte',
      router: 'phone/src/lib/router.svelte.js',
      fr: 'phone/src/lib/freshness.svelte.js',
      snap: 'phone/src/lib/homesnap.svelte.js',
      conn: 'phone/src/lib/conn.svelte.js',
      off: 'phone/src/lib/offline.svelte.js'
    }
  });
  srv = {
    ...library(),
    resume: [movie({ Id: 'cw1', Name: 'Live Resume One', UserData: { PlaybackPositionTicks: 6e9, PlayedPercentage: 20, Played: false } })],
    nextup: [episode({ Id: 'nu1', Name: 'Live Next One', SeriesId: 'sx' })],
    latestMovies: [movie({ Id: 'lm1', Name: 'Latest Movie One' })],
    latestShows: [series({ Id: 'ls1', Name: 'Latest Show One' })]
  };
  net = mockFetch();
  if (!hang) routes();
  m.router.markBooted();
}

async function mountScreen(name, props) {
  const target = document.createElement('div');
  document.body.append(target);
  comp = m.svelte.mount(m[name].default, { target, props });
  m.svelte.flushSync();
  return target;
}

const reqs = (p) => net.calls.filter((c) => !isMarker(c) && c.path === p);
const latest = (k) => reqs('/Items/Latest').filter((c) => kindOf(c) === k);
const gridReqs = () => net.calls.filter((c) => c.path === '/Items' && !isMarker(c));
const markerRounds = () => net.calls.filter((c) => isMarker(c) && kindOf(c) === 'Movie').length;

/** Mount, let the live load and the freshness baseline land; returns the request counts after. */
async function loaded(name, props) {
  const target = await mountScreen(name, props);
  await clock.tick(2 * SEC); // live load + first marker round (300 ms)
  expect(markerRounds()).toBe(1);
  return target;
}
const counts = () => ({
  resume: reqs('/UserItems/Resume').length,
  nextup: reqs('/Shows/NextUp').length,
  movies: latest('Movie').length,
  shows: latest('Series').length,
  grid: gridReqs().length,
  genres: reqs('/Genres').length
});
const delta = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]]));
const ZERO = { resume: 0, nextup: 0, movies: 0, shows: 0, grid: 0, genres: 0 };

/* ---------------------------------------------------------- Home: changes ---- */

describe('Home revalidates only the rails a change touches', () => {
  it('position only (someone watching on the TV) → Continue Watching only', async () => {
    await setup();
    await loaded('Home', { active: true });
    const c0 = counts();
    srv.played.UserData.PlaybackPositionTicks = 9e9;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, resume: 1 });
  });

  it('a movie added → the Latest Movies rail only', async () => {
    await setup();
    await loaded('Home', { active: true });
    const c0 = counts();
    srv.movie.total = 11;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, movies: 1 });
  });

  it('an episode added → Latest Shows and Next Up', async () => {
    await setup();
    await loaded('Home', { active: true });
    const c0 = counts();
    srv.tv.total = 51;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, shows: 1, nextup: 1 });
  });

  it('an episode watched elsewhere → Continue Watching, Next Up and Latest Shows (watched ticks)', async () => {
    await setup();
    await loaded('Home', { active: true });
    const c0 = counts();
    srv.played.UserData.Played = true;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, resume: 1, nextup: 1, shows: 1 });
  });

  it('a movie watched elsewhere → Continue Watching, Next Up and Latest Movies', async () => {
    await setup();
    await loaded('Home', { active: true });
    const c0 = counts();
    srv.played = { Id: 'm3', Type: 'Movie', UserData: { Played: true } };
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, resume: 1, nextup: 1, movies: 1 });
  });
});

/* ------------------------------------------------------------ Home: hero ---- */

describe('the Home hero stays on the title it opened on', () => {
  it('30 s without a touch: still the first slide, its buttons the live ones, nothing asked for', async () => {
    await setup();
    const target = await loaded('Home', { active: true });
    const hero = target.querySelector('.homehero');
    expect(hero.querySelectorAll('.homehero__body').length).toBe(3); // cw1, ls1, lm1
    const live = () => [...hero.querySelectorAll('.homehero__body')].filter((b) => !b.inert).map((b) => b.querySelector('.hero__title').textContent);
    expect(live()).toEqual(['Live Resume One']);
    // every backdrop loads at once (happy-dom never reports one as complete)
    for (const img of hero.querySelectorAll('img')) Object.defineProperty(img, 'complete', { value: true });
    const before = net.calls.filter((c) => !isMarker(c)).length;

    await clock.tick(30 * SEC);
    m.svelte.flushSync();
    expect(hero.__carousel.p).toBe(0);
    expect(hero.__carousel.anim).toBe(null);
    expect(live()).toEqual(['Live Resume One']);
    expect(net.calls.filter((c) => !isMarker(c)).length).toBe(before);
  });
});

const CW2 = () => movie({ Id: 'cw2', Name: 'Live Resume Two', UserData: { PlaybackPositionTicks: 3e9, PlayedPercentage: 10, Played: false } });
const cwCells = (target) => [...target.querySelectorAll('[data-cell^="cw-"]')].map((c) => c.dataset.cell);
const liveTitle = (target) => [...target.querySelectorAll('.homehero__body')].filter((b) => !b.inert).map((b) => b.querySelector('.hero__title').textContent);

describe('the title the hero resumes shows once', () => {
  it('the rail lists the other titles in progress, and none of them comes again as a "new" slide', async () => {
    await setup();
    srv.resume.push(CW2());
    srv.latestMovies.unshift(movie({ Id: 'cw2', Name: 'Live Resume Two' })); // in progress and newly added
    const target = await loaded('Home', { active: true });
    expect(liveTitle(target)).toEqual(['Live Resume One']);
    expect(cwCells(target)).toEqual(['cw-cw2']);
    const slides = [...target.querySelectorAll('.homehero__body')].map((b) => b.querySelector('.hero__eyebrow').textContent + ': ' + b.querySelector('.hero__title').textContent);
    expect(slides).toEqual(['Continue watching: Live Resume One', 'New in your library: Latest Show One', 'New in your library: Latest Movie One']);
  });

  it('one title in progress: it is the hero, there is no Continue Watching rail, and Resume starts it', async () => {
    await setup();
    net.on('POST', /\/PlaybackInfo/, net.hang());
    const target = await loaded('Home', { active: true });
    expect(cwCells(target)).toEqual([]);
    expect([...target.querySelectorAll('section.rail')].map((s) => s.getAttribute('aria-label'))).not.toContain('Continue Watching');
    const resume = [...target.querySelectorAll('.homehero__body:not([inert]) .hero__actions button')].find((b) => b.textContent.trim() === 'Resume');
    resume.click();
    await clock.tick(500);
    expect(net.callsTo(/\/Items\/cw1\/PlaybackInfo/).length).toBeGreaterThan(0);
  });

  it('a hold on the hero’s text opens the menu its tile had', async () => {
    await setup();
    srv.resume.push(CW2());
    const target = await loaded('Home', { active: true });
    const body = target.querySelector('.homehero__body:not([inert])');
    const down = new Event('pointerdown', { bubbles: true });
    Object.assign(down, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 100, clientY: 400 });
    body.querySelector('.hero__title').dispatchEvent(down);
    await clock.tick(400);
    expect(document.querySelector('.ctx')).toBe(null); // not yet: 500 ms
    await clock.tick(200);
    m.svelte.flushSync();
    const items = () => [...document.querySelectorAll('.ctx [role="menuitem"]')];
    expect(items().map((b) => b.textContent.trim())).toEqual(['Play from beginning', 'Mark as watched', 'Remove from Continue Watching']);
    expect(document.querySelector('.ctx').getAttribute('aria-label')).toBe('Live Resume One');
    body.dispatchEvent(new Event('pointerup', { bubbles: true }));
  });

  it('the ⋯ beside Details opens the same menu, named for the title, and lifts it out of the hero’s text', async () => {
    await setup();
    srv.resume.push(CW2());
    const target = await loaded('Home', { active: true });
    const body = target.querySelector('.homehero__body:not([inert])');
    const more = body.querySelector('.hero__actions > .hero__more');
    expect(more.getAttribute('aria-label')).toBe('More actions for Live Resume One');
    expect(more.previousElementSibling.textContent.trim()).toBe('Details');
    more.click();
    m.svelte.flushSync();
    expect([...document.querySelectorAll('.ctx [role="menuitem"]')].map((b) => b.textContent.trim())).toEqual(['Play from beginning', 'Mark as watched', 'Remove from Continue Watching']);
    expect(document.querySelector('.ctx').getAttribute('aria-label')).toBe('Live Resume One');
    await clock.tick(50);
    expect(body.style.visibility).toBe('hidden'); // one copy: the lifted preview
  });

  it('nothing in progress: the hero is the next episode, it is no Next Up tile, and a hold opens that tile’s menu', async () => {
    await setup();
    srv.resume = [];
    srv.nextup.push(episode({ Id: 'nu2', Name: 'Live Next Two', SeriesId: 'ls1' })); // of a newly added show
    const target = await loaded('Home', { active: true });
    const slides = [...target.querySelectorAll('.homehero__body')].map((b) => b.querySelector('.hero__eyebrow').textContent + ': ' + b.querySelector('.hero__meta').textContent);
    expect(slides[0]).toBe('Next episode: Live Next One');
    expect(slides.slice(1).every((s) => s.startsWith('New in your library: '))).toBe(true);
    const body = target.querySelector('.homehero__body:not([inert])');
    expect(body.querySelector('[role="progressbar"]')).toBe(null);
    expect([...body.querySelectorAll('.hero__actions button')].map((b) => b.textContent.trim() || b.getAttribute('aria-label'))).toEqual(['Play', 'Details', 'More actions for Test Series']);
    expect([...target.querySelectorAll('[data-cell^="nextup-"]')].map((c) => c.dataset.cell)).toEqual(['nextup-nu2']);
    expect(cwCells(target)).toEqual([]);

    const down = new Event('pointerdown', { bubbles: true });
    Object.assign(down, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 100, clientY: 400 });
    body.querySelector('.hero__title').dispatchEvent(down);
    await clock.tick(600);
    m.svelte.flushSync();
    expect([...document.querySelectorAll('.ctx [role="menuitem"]')].map((b) => b.textContent.trim())).toEqual(['Play from beginning', 'Mark as watched', 'Remove from Next Up']);
    body.dispatchEvent(new Event('pointerup', { bubbles: true }));
  });

  it('nothing in progress: the ⋯ of the next episode opens its Next Up menu', async () => {
    await setup();
    srv.resume = [];
    const target = await loaded('Home', { active: true });
    target.querySelector('.homehero__body:not([inert]) .hero__more').click();
    m.svelte.flushSync();
    expect([...document.querySelectorAll('.ctx [role="menuitem"]')].map((b) => b.textContent.trim())).toEqual(['Play from beginning', 'Mark as watched', 'Remove from Next Up']);
  });

  it('a "new" slide has no menu and no ⋯', async () => {
    await setup();
    srv.resume = [];
    srv.nextup = [];
    net.on('GET', /\/Shows\/ls1\/Episodes/, () => ({ Items: [] })); // the new show's first episode, looked up for Play
    const target = await loaded('Home', { active: true });
    expect(liveTitle(target)).toEqual(['Latest Show One']);
    expect(target.querySelector('.hero__more')).toBe(null);
    const down = new Event('pointerdown', { bubbles: true });
    Object.assign(down, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 100, clientY: 400 });
    target.querySelector('.homehero__body:not([inert]) .hero__title').dispatchEvent(down);
    await clock.tick(800);
    m.svelte.flushSync();
    expect(document.querySelector('.ctx')).toBe(null);
  });

  it('swiped to a new arrival, then away to another tab and back: the hero is on the title to resume again', async () => {
    await setup();
    const target = await loaded('Home', { active: true });
    const hero = target.querySelector('.homehero');
    hero.__carousel.cb.onsettle(1); // a swipe settled on the second slide
    m.svelte.flushSync();
    expect(liveTitle(target)).toEqual(['Latest Show One']);
    // a refetch keeps the slide the user swiped to
    srv.played.UserData.PlaybackPositionTicks = 9e9;
    await clock.tick(90 * SEC);
    m.svelte.flushSync();
    expect(liveTitle(target)).toEqual(['Latest Show One']);

    m.router.switchTab('movies');
    m.svelte.flushSync();
    m.router.switchTab('home');
    m.svelte.flushSync();
    expect(liveTitle(target)).toEqual(['Live Resume One']);
    expect(hero.__carousel.p).toBe(0);
  });
});

/* ------------------------------------------------------- Library: changes ---- */

describe('a poster grid shows watched ticks, not positions', () => {
  it('Movies: position only → no reload; a movie watched → the grid reloads; an episode watched → not', async () => {
    await setup();
    await loaded('Library', { params: { type: 'movies' }, active: true });
    let c0 = counts();
    srv.played.UserData.PlaybackPositionTicks = 9e9;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual(ZERO);

    c0 = counts();
    srv.played.UserData.Played = true; // an Episode
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual(ZERO);

    c0 = counts();
    srv.played = { Id: 'm3', Type: 'Movie', UserData: { Played: true } };
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, grid: 1 });
    expect(kindOf(gridReqs().at(-1))).toBe('Movie');
  });

  it('Movies: a movie added → the grid and the genre list; an episode added → nothing', async () => {
    await setup();
    await loaded('Library', { params: { type: 'movies' }, active: true });
    let c0 = counts();
    srv.tv.total = 51;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual(ZERO);
    c0 = counts();
    srv.movie.total = 11;
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, grid: 1, genres: 1 });
  });

  it('Shows: position only → no reload; an episode added → the shows grid', async () => {
    await setup();
    await loaded('Library', { params: { type: 'shows' }, active: true });
    let c0 = counts();
    srv.played.UserData.LastPlayedDate = '2026-01-01T12:00:00Z';
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual(ZERO);
    c0 = counts();
    srv.tv.top = 'e51';
    await clock.tick(90 * SEC);
    expect(delta(c0, counts())).toEqual({ ...ZERO, grid: 1, genres: 1 });
    expect(kindOf(gridReqs().at(-1))).toBe('Series');
  });
});

/* ------------------------------------------------------- Home: snapshot ---- */

const text = (el) => el.textContent.replace(/\s+/g, ' ');

describe('Home and its snapshot', () => {
  it('a live load is saved 1.5 s later under reel.homeSnap.u1: the four rails, trimmed (no MediaSources)', async () => {
    await setup();
    await mountScreen('Home', { active: true });
    await clock.tick(500);
    expect(srv.resume[0].MediaSources).toBeTruthy();
    await clock.tick(1500);
    const s = readJSON('reel.homeSnap.u1');
    expect(s && s.v).toBe(1);
    const paths = s.entries.map((e) => e[0]);
    expect(paths.map((p) => p.split('?')[0]).sort()).toEqual(['/Items/Latest', '/Items/Latest', '/Shows/NextUp', '/UserItems/Resume']);
    const cw = s.entries.find((e) => e[0].startsWith('/UserItems/Resume'))[1].data.Items[0];
    expect(cw.Id).toBe('cw1');
    expect(cw.MediaSources).toBeUndefined();
    expect(m.snap.homeSnap.shown).toBe(true);
  });

  it('Recently Added asks only for what its tiles and hero slides show: no Overview, no MediaSources', async () => {
    await setup();
    await mountScreen('Home', { active: true });
    await clock.tick(500);
    const fields = (c) => new URLSearchParams(c.query).get('Fields').split(',');
    const asked = [...latest('Movie'), ...latest('Series')].map(fields);
    expect(asked).toHaveLength(2);
    for (const f of asked) {
      expect(f).toEqual(expect.arrayContaining(['Genres', 'ProviderIds']));
      expect(f).not.toContain('Overview');
      expect(f).not.toContain('MediaSources');
    }
    // the play-state rails keep both: a tap plays from the item, and the player prints its overview
    expect(fields(reqs('/UserItems/Resume')[0])).toEqual(expect.arrayContaining(['Overview', 'MediaSources']));
  });

  it('next start: painted from the snapshot in the mount itself, before any answer; a Continue Watching tap waits for the live item', async () => {
    // session 1: a live load writes the snapshot
    await setup();
    srv.resume.push(CW2());
    await mountScreen('Home', { active: true });
    await clock.tick(2000);
    const raw = localStorage.getItem('reel.homeSnap.u1');
    expect(raw).toBeTruthy();
    m.svelte.unmount(comp);
    comp = null;
    for (const [t, type, fn, o] of added) t.removeEventListener(type, fn, o);
    added = [];

    // session 2: the same user, the server slow to answer the rails
    await setup({ storage: { 'reel.homeSnap.u1': raw }, hang: true });
    srv.resume.push(CW2());
    const gate = {};
    const live = new Promise((res) => (gate.open = res));
    net.on('GET', /./, () => live.then(() => ({ Items: [], TotalRecordCount: 0 })));
    net.on('GET', '/UserItems/Resume', () => live.then(() => ({ Items: srv.resume, TotalRecordCount: 2 })));
    net.on('GET', '/Shows/NextUp', () => live.then(() => ({ Items: srv.nextup, TotalRecordCount: 1 })));
    net.on('GET', '/Items/Latest', (req) => live.then(() => (kindOf(req) === 'Movie' ? srv.latestMovies : srv.latestShows)));
    net.on('GET', /\/api\/trending\?type=/, []);
    net.on('POST', /\/PlaybackInfo/, net.hang());
    const target = await mountScreen('Home', { active: true });
    // synchronously after mount: the snapshot's hero and tiles, no answer has landed
    expect(text(target)).toContain('Continue Watching');
    expect(liveTitle(target)).toEqual(['Live Resume One']);
    expect(cwCells(target)).toEqual(['cw-cw2']);
    expect(m.snap.homeSnap.shown).toBe(true);

    // a tap on the snapshot tile: nothing plays from a MediaSources-less copy
    target.querySelector('[data-cell="cw-cw2"] [role="button"]').click();
    await clock.tick(1000);
    expect(net.callsTo(/\/PlaybackInfo/)).toEqual([]);
    expect(target.querySelector('[data-cell="cw-cw2"] .is-pressed')).not.toBe(null);

    // the live answer lands → the start goes ahead with the live item
    gate.open();
    await clock.tick(1000);
    const pi = net.callsTo(/\/Items\/cw2\/PlaybackInfo/);
    expect(pi.length).toBeGreaterThan(0);
    // with the live copy: its MediaSource (the snapshot copy has none to name)
    expect(pi[0].body.MediaSourceId).toBe(srv.resume[1].MediaSources[0].Id);
  });

  // with nothing in progress the hero's first slide is a new show: it asks for that show's first episode
  const firstEpisode = () => net.on('GET', /\/Shows\/[^/]+\/Episodes/, { Items: [], TotalRecordCount: 0 });
  /* session 1 with nothing in progress writes the snapshot; `edit` changes it; session 2 mounts with the server silent */
  async function restart(edit = (s) => s) {
    await setup();
    firstEpisode();
    srv.resume = [];
    srv.nextup = [];
    edit(srv);
    await mountScreen('Home', { active: true });
    await clock.tick(2000);
    const snap = readJSON('reel.homeSnap.u1');
    m.svelte.unmount(comp);
    comp = null;
    for (const [t, type, fn, o] of added) t.removeEventListener(type, fn, o);
    added = [];
    return snap;
  }

  it('a snapshot whose Recently Added was saved under another request, nothing in progress: Home loads, it does not call the library empty', async () => {
    const snap = await restart();
    // what an update that changes the rails' request leaves behind: the old keys
    for (const e of snap.entries) if (e[0].startsWith('/Items/Latest')) e[0] += '%2COverview';
    await setup({ storage: { 'reel.homeSnap.u1': snap }, hang: true });
    srv.resume = [];
    srv.nextup = [];
    const gate = {};
    const live = new Promise((res) => (gate.open = res));
    net.on('GET', /./, () => live.then(() => ({ Items: [], TotalRecordCount: 0 })));
    net.on('GET', '/Items/Latest', (req) => live.then(() => (kindOf(req) === 'Movie' ? srv.latestMovies : srv.latestShows)));
    net.on('GET', /\/api\/trending\?type=/, []);
    const target = await mountScreen('Home', { active: true });
    expect(text(target)).not.toContain('Your library is empty');
    expect(target.querySelector('main').getAttribute('aria-busy')).toBe('true');
    expect(target.querySelector('.skel--hero')).not.toBe(null);

    gate.open();
    await clock.tick(1000);
    expect(target.querySelector('main').hasAttribute('aria-busy')).toBe(false);
    expect(text(target)).toContain('Latest Movie One');
    expect(text(target)).not.toContain('Your library is empty');
  });

  it('a snapshot of a library that was empty is painted as that, before any answer', async () => {
    const snap = await restart((s) => {
      s.latestMovies = [];
      s.latestShows = [];
    });
    await setup({ storage: { 'reel.homeSnap.u1': snap }, hang: true });
    net.on('GET', /./, net.hang());
    const target = await mountScreen('Home', { active: true });
    expect(text(target)).toContain('Your library is empty');
    expect(target.querySelector('.skel--hero')).toBe(null);
  });

  it('the same snapshot, the only title in progress removed from Continue Watching: Home loads, it does not call the library empty', async () => {
    const snap = await restart((s) => {
      s.resume = [movie({ Id: 'cw1', Name: 'Live Resume One', UserData: { PlaybackPositionTicks: 6e9, PlayedPercentage: 20, Played: false } })];
    });
    expect(snap.entries.find((e) => e[0].startsWith('/UserItems/Resume'))[1].data.Items.map((i) => i.Id)).toEqual(['cw1']);
    for (const e of snap.entries) if (e[0].startsWith('/Items/Latest')) e[0] += '%2COverview';
    await setup({ storage: { 'reel.homeSnap.u1': snap, 'reel.homeHidden.u1': { cw: { cw1: String(6e9) }, nu: {} } }, hang: true });
    net.on('GET', /./, net.hang());
    const target = await mountScreen('Home', { active: true });
    expect(text(target)).not.toContain('Your library is empty');
    expect(target.querySelector('main').getAttribute('aria-busy')).toBe('true');
    expect(target.querySelector('.skel--hero')).not.toBe(null);
  });

  it('another user’s snapshot is never painted', async () => {
    await setup();
    await mountScreen('Home', { active: true });
    await clock.tick(2000);
    const raw = localStorage.getItem('reel.homeSnap.u1');
    m.svelte.unmount(comp);
    comp = null;
    for (const [t, type, fn, o] of added) t.removeEventListener(type, fn, o);
    added = [];

    await setup({
      storage: {
        'reel.userId': 'u2',
        'reel.token': 'tok-u2',
        'reel.accounts': [{ server: 'http://jf.test', userId: 'u1', userName: 'A', token: 'tok-u1' }],
        'reel.homeSnap.u1': raw
      },
      hang: true
    });
    net.on('GET', /./, net.hang());
    const target = await mountScreen('Home', { active: true });
    expect(target.querySelector('[data-cell="cw-cw1"]')).toBe(null);
    expect(text(target)).not.toContain('Continue Watching');
    expect(m.snap.homeSnap.shown).toBe(false);
  });
});

/* ------------------------------------------- Home without the server ---- */

describe('without the server, a title saved on the iPhone plays from Home', () => {
  const copy = (id, o) => ({ id, user: 'u1', dir: 'u1.' + id, type: 'Movie', title: id, state: 'done', done: 3, total: 3, pos: 0, posAt: 0, sync: false, dur: 3000, ...o });
  const resume = (target) => [...target.querySelectorAll('.homehero__body:not([inert]) .hero__actions button')].find((b) => b.textContent.trim() === 'Resume');
  // a tile that cannot start is shown disabled; one that can is not
  const off = (target, cell) => target.querySelector(`[data-cell="${cell}"] [role="button"]`).getAttribute('aria-disabled') === 'true';
  async function offlineHome(index) {
    await setup({ storage: { 'reel.offline': index } });
    srv.resume.push(CW2());
    net.on('POST', /\/PlaybackInfo/, net.hang());
    const target = await loaded('Home', { active: true });
    const play = vi.spyOn(m.off, 'playOffline').mockResolvedValue(true);
    m.conn.conn.offline = true;
    m.svelte.flushSync();
    return { target, play };
  }

  it('the hero’s title is saved: Resume stays enabled and starts the copy; a tile without a copy is disabled and does nothing', async () => {
    const { target, play } = await offlineHome([copy('cw1'), copy('cw2', { state: 'paused', done: 1 })]);
    expect(resume(target).disabled).toBe(false);
    resume(target).click();
    await clock.tick(100);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][0]).toBe('cw1');
    // the item Home shows goes along: where the title was left, as far as this iPhone knows
    expect(play.mock.calls[0][1].last).toMatchObject({ Id: 'cw1', UserData: { PlaybackPositionTicks: 6e9 } });
    // an unfinished copy is no copy: that tile and the Next Up tile without one are disabled
    expect(off(target, 'cw-cw2')).toBe(true);
    expect(off(target, 'nextup-nu1')).toBe(true);
    target.querySelector('[data-cell="cw-cw2"] [role="button"]').click();
    target.querySelector('[data-cell="nextup-nu1"] [role="button"]').click();
    await clock.tick(100);
    expect(play).toHaveBeenCalledTimes(1);
    expect(net.callsTo(/\/PlaybackInfo/)).toEqual([]);
  });

  it('a tile’s title is saved: a tap starts the copy; the hero has none and its Resume is disabled', async () => {
    const { target, play } = await offlineHome([copy('cw2'), copy('cw1', { user: 'u2', dir: 'u2.cw1' })]);
    expect(resume(target).disabled).toBe(true);
    expect(off(target, 'cw-cw2')).toBe(false);
    expect(off(target, 'nextup-nu1')).toBe(true);
    target.querySelector('[data-cell="cw-cw2"] [role="button"]').click();
    await clock.tick(100);
    expect(play.mock.calls.map((c) => c[0])).toEqual(['cw2']);
  });

  it('with the server answering, the same tap streams: the copy is for when it does not', async () => {
    const { target, play } = await offlineHome([copy('cw1'), copy('cw2')]);
    m.conn.conn.offline = false;
    m.svelte.flushSync();
    expect(off(target, 'nextup-nu1')).toBe(false);
    target.querySelector('[data-cell="cw-cw2"] [role="button"]').click();
    await clock.tick(500);
    expect(play).not.toHaveBeenCalled();
    expect(net.callsTo(/\/Items\/cw2\/PlaybackInfo/).length).toBeGreaterThan(0);
  });
});
