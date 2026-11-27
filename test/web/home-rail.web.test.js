/* Home on the web: one Continue Watching rail (Home.svelte's paintWeb). The
 * titles in progress come first, the next episodes of the other shows being
 * watched (/Shows/NextUp) after them; there is no Next Up rail. The hero is
 * the first title in progress, which the rail leaves out (Home.svelte's
 * `rail`) — a next episode is never the hero.
 *
 * Home.svelte is mounted in the web build against a fake Jellyfin
 * (mockFetch), as test/phone/home.freshness.test.js mounts the phone's. */
import { describe, it, expect, afterEach } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';
import { useClock } from '../helpers/time.js';
import { movie, episode, series } from '../helpers/media.js';

/** @type {any} */
let m;
/** @type {any} */
let comp = null;
afterEach(() => {
  try {
    if (comp) m.svelte.unmount(comp);
  } catch {}
  comp = null;
  document.body.innerHTML = '';
  delete (/** @type {any} */ (globalThis).IntersectionObserver);
});

const param = (/** @type {any} */ req, /** @type {string} */ k) => new URLSearchParams(req.query).get(k);

/** Mounts Home over these answers, live load landed. @param {{ resume?: any[], nextup?: any[], storage?: Record<string, string> }} o */
async function home({ resume = [], nextup = [], storage = {} }) {
  const clock = useClock();
  /** @type {any} */ (globalThis).IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  m = await freshImport({
    storage,
    modules: { svelte: 'node_modules/svelte/src/index-client.js', Home: 'phone/src/screens/Home.svelte', router: 'phone/src/lib/router.svelte.js' }
  });
  const latestMovies = [movie({ Id: 'lm1', Name: 'Latest Movie One' })];
  const latestShows = [series({ Id: 'ls1', Name: 'Latest Show One' })];
  const net = mockFetch();
  net.on('GET', (/** @type {any} */ req) => req.path === '/Items', (/** @type {any} */ req) => ({ Items: [{ Id: 'top-' + param(req, 'IncludeItemTypes') }], TotalRecordCount: 1 }));
  net.on('GET', '/UserItems/Resume', () => ({ Items: resume, TotalRecordCount: resume.length }));
  net.on('GET', '/Shows/NextUp', () => ({ Items: nextup, TotalRecordCount: nextup.length }));
  net.on('GET', '/Items/Latest', (/** @type {any} */ req) => (param(req, 'IncludeItemTypes') === 'Movie' ? latestMovies : latestShows));
  net.on('GET', /\/api\/trending\?type=/, []);
  net.on('GET', (/** @type {any} */ req) => /^\/Items\/[^/]+$/.test(req.path) && req.path !== '/Items/Latest', (/** @type {any} */ req) => [...latestMovies, ...latestShows].find((i) => i.Id === req.path.split('/')[2]) || net.status(404));
  m.router.markBooted();
  const target = document.createElement('div');
  document.body.append(target);
  comp = m.svelte.mount(m.Home.default, { target, props: { active: true } });
  m.svelte.flushSync();
  await clock.tick(2000);
  m.svelte.flushSync();
  return target;
}

const rails = (/** @type {Element} */ t) => [...t.querySelectorAll('section.rail')].map((s) => s.getAttribute('aria-label'));
/** the Continue Watching cells, in order */
const cells = (/** @type {Element} */ t) =>
  [...t.querySelectorAll('section[aria-label="Continue Watching"] [data-cell]')].map((c) => ({
    cell: c.getAttribute('data-cell'),
    name: c.querySelector('[aria-label^="Play "]')?.getAttribute('aria-label'),
    sub: c.querySelector('.tile__sub')?.textContent,
    bar: !!c.querySelector('.tile__progress')
  }));
const heroText = (/** @type {Element} */ t) => ({
  eyebrow: t.querySelector('.hero__eyebrow')?.textContent,
  title: t.querySelector('.hero__title')?.textContent,
  button: t.querySelector('.hero__actions button')?.textContent?.trim()
});

const HALF = { PlaybackPositionTicks: 135e8, PlayedPercentage: 50, Played: false };

describe('web Home: one Continue Watching rail', () => {
  it('titles in progress first, then the next episodes of the other shows; no Next Up rail', async () => {
    const t = await home({
      resume: [
        movie({ Id: 'cw1', Name: 'Started Movie', UserData: HALF }),
        episode({ Id: 'cw2', Name: 'Half an Episode', SeriesId: 'sa', SeriesName: 'Show A', IndexNumber: 2, UserData: HALF })
      ],
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu2', Name: 'After the Half', SeriesId: 'sa', SeriesName: 'Show A', IndexNumber: 3 }) // its show is in progress already
      ]
    });
    expect(rails(t).filter((r) => r === 'Continue Watching' || r === 'Next Up')).toEqual(['Continue Watching']);
    expect(t.querySelector('[data-cell^="nextup-"]')).toBe(null);
    expect(cells(t)).toEqual([
      { cell: 'cw-cw2', name: 'Play Show A', sub: 'S1 · E2 · 23m left', bar: true },
      { cell: 'cw-nu1', name: 'Play Show B', sub: 'S1 · E4 · 45m', bar: false }
    ]);
    expect(heroText(t)).toEqual({ eyebrow: 'Continue watching', title: 'Started Movie', button: 'Resume' });
  });

  it('with nothing in progress the next episodes are the rail, all of them drawn, and the hero is a new title to Play', async () => {
    const t = await home({
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu3', Name: 'Another Next', SeriesId: 'sc', SeriesName: 'Show C', ParentIndexNumber: 2, IndexNumber: 1, UserData: { PlayedPercentage: 12, Played: false } })
      ]
    });
    expect(rails(t)[0]).toBe('Continue Watching');
    expect(cells(t)).toEqual([
      { cell: 'cw-nu1', name: 'Play Show B', sub: 'S1 · E4 · 45m', bar: false },
      { cell: 'cw-nu3', name: 'Play Show C', sub: 'S2 · E1 · 45m', bar: false }
    ]);
    expect(heroText(t)).toEqual({ eyebrow: 'New in your library', title: 'Latest Show One', button: 'Play' });
    expect(t.querySelector('.hero__progress')).toBe(null);
  });

  it('a next episode removed earlier stays out, the title in progress removed earlier too', async () => {
    const t = await home({
      storage: { 'reel.homeHidden.u1': JSON.stringify({ cw: { cw1: String(HALF.PlaybackPositionTicks) }, nu: { sb: 'nu1' } }) },
      resume: [movie({ Id: 'cw1', Name: 'Started Movie', UserData: HALF }), movie({ Id: 'cw3', Name: 'Other Movie', UserData: HALF })],
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu3', Name: 'Another Next', SeriesId: 'sc', SeriesName: 'Show C', IndexNumber: 1 })
      ]
    });
    expect(cells(t).map((c) => c.cell)).toEqual(['cw-nu3']);
    expect(heroText(t).title).toBe('Other Movie');
  });

  it('one title in progress and no next episode: it is the hero and there is no Continue Watching rail', async () => {
    const t = await home({ resume: [movie({ Id: 'cw1', Name: 'Started Movie', UserData: HALF })] });
    expect(rails(t)).not.toContain('Continue Watching');
    expect(heroText(t)).toEqual({ eyebrow: 'Continue watching', title: 'Started Movie', button: 'Resume' });
  });
});
