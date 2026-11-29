/* Home on the phone: the caption of a requested title that leads Recently
 * Added (Home.svelte's `dlOf` / `pendName`). A movie that is downloading says
 * the time left in the compact form of Home's other captions ("1h 0m left");
 * its name spells the status and the time out. Without a time, for a show,
 * for an import and while the feed is stale the status stays, without the
 * percent the ring holds.
 *
 * Home.svelte is mounted in the phone build against a fake Jellyfin
 * (mockFetch), as test/web/home-pending.web.test.js does for the web. */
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
 * @param {any[]} feed */
async function home(feed) {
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
      activity: 'src/lib/activity.svelte.js'
    }
  });
  const latestMovies = [movie({ Id: 'lm1', Name: 'Latest Movie One' })];
  const latestShows = [series({ Id: 'ls1', Name: 'Latest Show One' })];
  const net = mockFetch();
  // a title search finds nothing: the library has none of the requested titles
  net.on('GET', (/** @type {any} */ req) => req.path === '/Items', (/** @type {any} */ req) =>
    param(req, 'searchTerm') ? { Items: [], TotalRecordCount: 0 } : { Items: [{ Id: 'top-' + param(req, 'IncludeItemTypes') }], TotalRecordCount: 1 }
  );
  net.on('GET', '/UserItems/Resume', () => ({ Items: [], TotalRecordCount: 0 }));
  net.on('GET', '/Shows/NextUp', () => ({ Items: [], TotalRecordCount: 0 }));
  net.on('GET', '/Items/Latest', (/** @type {any} */ req) => (param(req, 'IncludeItemTypes') === 'Movie' ? latestMovies : latestShows));
  net.on('GET', (/** @type {any} */ req) => /^\/Shows\/[^/]+\/Episodes$/.test(req.path), () => ({ Items: [], TotalRecordCount: 0 }));
  net.on('GET', /\/api\/trending\?type=/, (/** @type {any} */ req) => ({ type: param(req, 'type'), results: [] }));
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
  return target;
}

/** moves the feed on and lets Home follow */
async function feedNow(/** @type {any[]} */ feed, stale = false) {
  m.activity.act.items = feed;
  m.activity.act.stale = stale;
  m.svelte.flushSync();
  await clock.tick(1000);
  m.svelte.flushSync();
}

/** the requested tiles of Recently Added <kind>, in order: accessible name and caption */
const pending = (/** @type {Element} */ t, /** @type {string} */ kind) => {
  const sec = [...t.querySelectorAll('section.rail')].find((s) => (s.querySelector('.rail__title')?.textContent || '').replace(/\s+/g, '') === 'RecentlyAdded' + kind);
  return [...(sec?.querySelectorAll('.tile') || [])]
    .filter((e) => /tile--(downloading|queued)/.test(e.className))
    .map((e) => ({ name: e.getAttribute('aria-label'), sub: e.querySelector('.tile__sub')?.textContent?.trim() || '' }));
};

describe('phone Home: the caption of a requested title in Recently Added', () => {
  it('a downloading movie says the time left in the compact form, hours and minutes or minutes alone; its name spells both out', async () => {
    const target = await home([grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })]);
    expect(pending(target, 'Movies')).toEqual([{ name: 'Glass Meridian Rising, Downloading 43%, 1 h 0 min left', sub: '1h 0m left' }]);

    await feedNow([grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', progress: 0.5, timeleft: '00:09:40' })]);
    expect(pending(target, 'Movies')).toEqual([{ name: 'Glass Meridian Rising, Downloading 50%, 10 min left', sub: '10m left' }]);

    await feedNow([grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', timeleft: '1.02:03:04' })]);
    expect(pending(target, 'Movies')[0].sub).toBe('26h 3m left');
  });

  it('without a time left, for an import and for a show the caption is the status without the percent', async () => {
    const target = await home([
      grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001', timeleft: null }),
      grab({ type: 'movie', title: 'Salt Road', media_id: '900002', status: 'importing', progress: 1 }),
      grab({ type: 'tv', title: 'Paper Lanterns', media_id: '400001', season: 1, episode: 1 })
    ]);
    expect(pending(target, 'Movies')).toEqual([
      { name: 'Glass Meridian Rising, Downloading 43%', sub: 'Downloading' },
      { name: 'Salt Road, Importing', sub: 'Importing' }
    ]);
    expect(pending(target, 'Shows')).toEqual([{ name: 'Paper Lanterns, Downloading 43%', sub: 'Downloading' }]);
  });

  it('a feed that stopped answering shows no time', async () => {
    const target = await home([grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })]);
    await feedNow([grab({ type: 'movie', title: 'Glass Meridian Rising', media_id: '900001' })], true);
    expect(pending(target, 'Movies')).toEqual([{ name: 'Glass Meridian Rising, Status unavailable', sub: 'Status unavailable' }]);
  });
});
