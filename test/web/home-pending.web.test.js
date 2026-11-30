/* Home on the web: a requested title that Jellyfin does not have yet leads
 * the Recently Added rail of its kind (Home.svelte's `pendMovies` /
 * `pendShows`), dimmed with its status, and opens its pending page. A group
 * that a rail tile claims stays that tile's badge; one that no tile claims is
 * looked up in Jellyfin first (`findJellyfin`) and is drawn only when the
 * library has no such title: the rail holds just the newest 16.
 *
 * Home.svelte is mounted in the web build against a fake Jellyfin
 * (mockFetch), as test/web/home-rail.web.test.js does. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';
import { useClock } from '../helpers/time.js';
import { movie, series } from '../helpers/media.js';

/** @type {any} */
let m;
/** @type {any} */
let comp = null;
/** @type {any} */
let clock;
afterEach(() => {
  try {
    if (comp) m.svelte.unmount(comp);
  } catch {}
  comp = null;
  document.body.innerHTML = '';
  delete (/** @type {any} */ (globalThis).IntersectionObserver);
});

const param = (/** @type {any} */ req, /** @type {string} */ k) => new URLSearchParams(req.query).get(k);

/** one row of the activity feed */
const grab = (/** @type {Record<string, any>} */ o) => ({
  id: 'q-' + o.media_id, subtitle: '', status: 'downloading', progress: 0.43, size_bytes: 1e9, timeleft: '01:00:00', quality: 'WEBDL-1080p',
  download_speed: 1e6, message: null, season: null, episode: null, poster: null, year: 2024, download_id: 'd-' + o.media_id, ...o
});

/** Mounts Home with these feed rows, live load landed.
 * @param {{ feed: any[], latestMovies?: any[], latestShows?: any[], library?: any[], search?: (req: any) => any, trendMovies?: any[] }} o
 *   `library`: what a Jellyfin title search (/Items?searchTerm=) can find; `trendMovies`: reel-api's trending movies */
async function home({ feed, latestMovies = [movie({ Id: 'lm1', Name: 'Latest Movie One' })], latestShows = [series({ Id: 'ls1', Name: 'Latest Show One' })], library = [], search, trendMovies = [] }) {
  clock = useClock();
  /** @type {any} */ (globalThis).IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // tiles grow in and shrink out: let each animation end at once (happy-dom never ends one)
  const animate = Element.prototype.animate;
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (/** @type {any[]} */ ...a) {
    const an = animate.apply(/** @type {any} */ (this), /** @type {any} */ (a));
    queueMicrotask(() => an.finish());
    return an;
  });
  m = await freshImport({
    modules: {
      svelte: 'node_modules/svelte/src/index-client.js',
      Home: 'phone/src/screens/Home.svelte',
      router: 'phone/src/lib/router.svelte.js',
      activity: 'src/lib/activity.svelte.js',
      nav: 'src/lib/nav.svelte.js'
    }
  });
  const net = mockFetch();
  const found = (/** @type {any} */ req) => {
    const term = (param(req, 'searchTerm') || '').toLowerCase();
    const type = param(req, 'IncludeItemTypes');
    const Items = library.filter((i) => i.Type === type && i.Name.toLowerCase().includes(term));
    return { Items, TotalRecordCount: Items.length };
  };
  net.on('GET', (/** @type {any} */ req) => req.path === '/Items', (/** @type {any} */ req) =>
    param(req, 'searchTerm') ? (search || found)(req) : { Items: [{ Id: 'top-' + param(req, 'IncludeItemTypes') }], TotalRecordCount: 1 }
  );
  net.on('GET', '/UserItems/Resume', () => ({ Items: [], TotalRecordCount: 0 }));
  net.on('GET', '/Shows/NextUp', () => ({ Items: [], TotalRecordCount: 0 }));
  net.on('GET', (/** @type {any} */ req) => /^\/Shows\/[^/]+\/Episodes$/.test(req.path), () => ({ Items: [], TotalRecordCount: 0 }));
  net.on('GET', '/Items/Latest', (/** @type {any} */ req) => (param(req, 'IncludeItemTypes') === 'Movie' ? latestMovies : latestShows));
  net.on('GET', /\/api\/trending\?type=/, (/** @type {any} */ req) => ({ type: param(req, 'type'), results: param(req, 'type') === 'movie' ? trendMovies : [] }));
  net.on('GET', (/** @type {any} */ req) => /^\/Items\/[^/]+$/.test(req.path) && req.path !== '/Items/Latest', (/** @type {any} */ req) => [...latestMovies, ...latestShows].find((i) => i.Id === req.path.split('/')[2]) || net.status(404));
  m.activity.act.items = feed;
  m.activity.act.loaded = true;
  m.router.markBooted();
  const target = document.createElement('div');
  document.body.append(target);
  comp = m.svelte.mount(m.Home.default, { target, props: { active: true } });
  m.svelte.flushSync();
  await clock.tick(2000);
  m.svelte.flushSync();
  return { target, net, searches: () => net.calls.filter((/** @type {any} */ c) => c.path === '/Items' && param(c, 'searchTerm')).map((/** @type {any} */ c) => param(c, 'searchTerm')) };
}

/** the tiles of Recently Added <kind>, in order: accessible name, caption, whether it is drawn as on its way */
const rail = (/** @type {Element} */ t, /** @type {string} */ kind) => {
  const sec = [...t.querySelectorAll('section.rail')].find((s) => (s.querySelector('.rail__title')?.textContent || '').replace(/\s+/g, ' ').trim() === 'Recently Added' + kind || (s.querySelector('.rail__title')?.textContent || '').replace(/\s+/g, ' ').trim() === 'Recently Added ' + kind);
  if (!sec) return null;
  return [...sec.querySelectorAll('.tile')].map((e) => ({
    name: e.getAttribute('aria-label'),
    sub: e.querySelector('.tile__sub')?.textContent?.trim() || '',
    pending: /tile--(downloading|queued)/.test(e.className)
  }));
};

describe('web Home: requested titles lead Recently Added while they download', () => {
  it('a movie and a show Jellyfin does not have lead their rails, the movie with the time left and the show with its status; a click opens the pending page', async () => {
    const { target, searches } = await home({
      feed: [
        grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' }),
        grab({ type: 'tv', title: 'Paper Lanterns', media_id: '400001', status: 'queued', progress: 0, season: 1, episode: 1, year: 2025 })
      ]
    });
    expect(rail(target, 'Movies')).toEqual([
      { name: 'Glass Meridian Rising, Downloading 43%, 1 h 0 min left', sub: '1 h 0 min left', pending: true },
      { name: 'Latest Movie One', sub: '2024', pending: false }
    ]);
    const shows = /** @type {any[]} */ (rail(target, 'Shows'));
    expect(shows.map((s) => [s.name, s.pending])).toEqual([['Paper Lanterns, Queued', true], ['Latest Show One', false]]);
    expect(shows[0].sub).toBe('S1 · 1 episode');
    expect(searches().sort()).toEqual(['Glass Meridian Rising', 'Paper Lanterns']);

    // the feed moves on: the tile follows, and Jellyfin is not asked again
    m.activity.act.items = [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', progress: 0.5, timeleft: '00:09:40' })];
    m.svelte.flushSync();
    await clock.tick(1000);
    m.svelte.flushSync();
    expect(/** @type {any[]} */ (rail(target, 'Movies'))[0]).toEqual({ name: 'Glass Meridian Rising, Downloading 50%, 10 min left', sub: '10 min left', pending: true });
    expect(/** @type {any[]} */ (rail(target, 'Shows')).map((s) => s.name)).toEqual(['Latest Show One']);
    expect(searches().length).toBe(2);

    /** @type {HTMLElement} */ (target.querySelector('.tile--downloading')).click();
    expect(m.nav.S.screen).toBe('pending');
    expect(m.nav.S.pendingKey).toBe('movie:900001');
  });

  it('the caption is the grid tile\'s: a movie without a time left its percent, a queued one "Waiting for a slot", a show its season and episodes; an import, a problem and a feed that stopped answering say so', async () => {
    const { target } = await home({
      feed: [
        grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', timeleft: null }),
        grab({ type: 'movie', title: 'Salt Road', media_id: '900002', status: 'importing', progress: 1 }),
        grab({ type: 'movie', title: 'Quiet Harbor', media_id: '900003', status: 'queued', progress: 0, timeleft: null }),
        grab({ type: 'movie', title: 'Iron Orchard', media_id: '900004', status: 'warning', progress: 0, timeleft: null, message: 'No files found' }),
        grab({ type: 'tv', title: 'Paper Lanterns', media_id: '400001', season: 1, episode: 1 }),
        grab({ type: 'tv', title: 'Paper Lanterns', media_id: '400001', season: 1, episode: 2, id: 'q-400001-2' })
      ]
    });
    expect(/** @type {any[]} */ (rail(target, 'Movies')).slice(0, 4)).toEqual([
      { name: 'Glass Meridian Rising, Downloading 43%', sub: '43%', pending: true },
      { name: 'Salt Road, Importing', sub: 'Importing', pending: true },
      { name: 'Quiet Harbor, Queued', sub: 'Waiting for a slot', pending: true },
      { name: 'Iron Orchard, Problem: No files found', sub: 'Problem: No files found', pending: true }
    ]);
    expect(/** @type {any[]} */ (rail(target, 'Shows'))[0]).toEqual({ name: 'Paper Lanterns, Downloading 43%', sub: 'S1 · 2 episodes', pending: true });

    m.activity.act.items = [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })];
    m.activity.act.stale = true;
    m.svelte.flushSync();
    await clock.tick(1000);
    m.svelte.flushSync();
    expect(/** @type {any[]} */ (rail(target, 'Movies'))[0]).toEqual({ name: 'Glass Meridian Rising, Status unavailable', sub: 'Status unavailable', pending: true });
  });

  it('a downloading movie that is also trending shows the time left on its Trending tile, the percent alone without one; the tile keeps the title as its name', async () => {
    const { target } = await home({
      trendMovies: [{ id: '900001', type: 'movie', title: 'Glass Meridian Rising', year: 2024, poster: null, added: true, imdb_id: 'tt900001', rating: 8, rating_votes: 1000, rank: 1, released: '2024-01-01' }],
      feed: [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })]
    });
    /** the Trending Movies tiles: accessible name, caption, whether drawn as on its way */
    const trend = () =>
      [...(/** @type {Element} */ ([...target.querySelectorAll('section.rail')].find((s) => (s.querySelector('.rail__title')?.textContent || '').replace(/\s+/g, '') === 'TrendingMovies'))).querySelectorAll('.tile')].map((e) => ({
        name: e.getAttribute('aria-label'),
        sub: e.querySelector('.tile__sub')?.textContent?.trim() || '',
        pending: /tile--(downloading|queued)/.test(e.className)
      }));
    expect(trend()).toEqual([{ name: 'Glass Meridian Rising', sub: '1 h 0 min left', pending: true }]);

    m.activity.act.items = [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', timeleft: null })];
    m.svelte.flushSync();
    await clock.tick(1000);
    m.svelte.flushSync();
    expect(trend()).toEqual([{ name: 'Glass Meridian Rising', sub: '43%', pending: true }]);
  });

  it('Enter on the pending tile opens the pending page too', async () => {
    const { target } = await home({ feed: [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })] });
    const tile = /** @type {HTMLElement} */ (target.querySelector('.tile--downloading'));
    expect(tile.tabIndex).toBe(0);
    tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(m.nav.S.pendingKey).toBe('movie:900001');
  });

  it('a download for a title of the rail is that tile\'s badge, with no lookup; one for an older library title is not drawn', async () => {
    const old = series({ Id: 'old1', Name: 'Old Show', ProviderIds: { Tvdb: '300000' } });
    const { target, searches } = await home({
      latestMovies: [movie({ Id: 'lm1', Name: 'Latest Movie One', ProviderIds: { Tmdb: '111' } })],
      library: [old],
      feed: [
        grab({ type: 'movie', title: 'Latest Movie One', media_id: '111' }), // an upgrade of a rail title
        grab({ type: 'tv', title: 'Old Show', media_id: '300000', season: 3, episode: 7 }) // a new episode of a show outside the newest 16
      ]
    });
    expect(rail(target, 'Movies')).toEqual([{ name: 'Latest Movie One', sub: '2024', pending: false }]);
    expect(target.querySelector('.tile .badge')?.textContent).toContain('Downloading 43%');
    expect(/** @type {any[]} */ (rail(target, 'Shows')).map((s) => s.name)).toEqual(['Latest Show One']);
    expect(searches()).toEqual(['Old Show']);
  });

  it('a rail with nothing added yet is drawn for the title on its way', async () => {
    const { target } = await home({ latestMovies: [], feed: [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })] });
    expect(/** @type {any[]} */ (rail(target, 'Movies')).map((s) => s.name)).toEqual(['Glass Meridian Rising, Downloading 43%, 1 h 0 min left']);
  });

  it('a lookup that fails draws nothing, and is asked again with the next feed', async () => {
    let fail = true;
    const { target, net, searches } = await home({
      feed: [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })],
      search: () => (fail ? net.status(500) : { Items: [], TotalRecordCount: 0 })
    });
    expect(/** @type {any[]} */ (rail(target, 'Movies')).map((s) => s.name)).toEqual(['Latest Movie One']);
    const n = searches().length;
    expect(n).toBeGreaterThan(0);
    fail = false;
    m.activity.act.items = [grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', progress: 0.6 })];
    m.svelte.flushSync();
    await clock.tick(1000);
    m.svelte.flushSync();
    expect(searches().length).toBe(n + 1);
    expect(/** @type {any[]} */ (rail(target, 'Movies')).map((s) => s.name)).toEqual(['Glass Meridian Rising, Downloading 60%, 1 h 0 min left', 'Latest Movie One']);
  });
});
