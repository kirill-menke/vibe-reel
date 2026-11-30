/* Home on the web: one Continue Watching rail (Home.svelte's paintWeb). The
 * titles in progress and the next episodes of the other shows being watched
 * (/Shows/NextUp) are merged by what was watched last (web/src/lib/cworder.js:
 * a show's date is its episode played last); without the dates the titles in
 * progress come first. There is no Next Up rail. The hero is the rail's
 * first title, and the rail leaves the hero's item out (Home.svelte's
 * `rail`); a newly added title is the hero only when there is neither.
 *
 * Home.svelte is mounted in the web build against a fake Jellyfin
 * (mockFetch), as test/phone/home.freshness.test.js mounts the phone's. */
import { describe, it, expect, afterEach, vi } from 'vitest';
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

/** Mounts Home over these answers, live load landed. `played`: the played episodes, newest first.
 * @param {{ resume?: any[], nextup?: any[], played?: any[], storage?: Record<string, string> }} o */
async function home({ resume = [], nextup = [], played = [], storage = {} }) {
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
  net.on('GET', (/** @type {any} */ req) => req.path === '/Items' && param(req, 'Filters') === 'IsPlayed', () => ({ Items: played }));
  net.on('GET', '/UserItems/Resume', () => ({ Items: resume, TotalRecordCount: resume.length }));
  net.on('GET', '/Shows/NextUp', () => ({ Items: nextup, TotalRecordCount: nextup.length }));
  net.on('GET', (/** @type {any} */ req) => /^\/Shows\/[^/]+\/Episodes$/.test(req.path), () => ({ Items: [], TotalRecordCount: 0 }));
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
const ago = (/** @type {number} */ min) => new Date(Date.parse('2026-11-30T20:00:00Z') - min * 60_000).toISOString();
const at = (/** @type {number} */ min, /** @type {any} */ ud = {}) => ({ ...ud, LastPlayedDate: ago(min) });

describe('web Home: one Continue Watching rail', () => {
  it('without play dates the titles in progress come first, then the next episodes of the other shows; no Next Up rail', async () => {
    const t = await home({
      resume: [
        movie({ Id: 'cw1', Name: 'Started Movie', UserData: HALF }),
        episode({ Id: 'cw2', Name: 'Half an Episode', SeriesId: 'sa', SeriesName: 'Show A', IndexNumber: 2, UserData: HALF }),
        movie({ Id: 'cw3', Name: 'Long Movie', RunTimeTicks: 2 * 3600e7, UserData: HALF })
      ],
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu2', Name: 'After the Half', SeriesId: 'sa', SeriesName: 'Show A', IndexNumber: 3 }) // its show is in progress already
      ]
    });
    expect(rails(t).filter((r) => r === 'Continue Watching' || r === 'Next Up')).toEqual(['Continue Watching']);
    expect(t.querySelector('[data-cell^="nextup-"]')).toBe(null);
    // the rail's captions take the hero's long form: the web's tiles have the room
    expect(cells(t)).toEqual([
      { cell: 'cw-cw2', name: 'Play Show A', sub: 'S1 · E2 · 23 min left', bar: true },
      { cell: 'cw-cw3', name: 'Play Long Movie', sub: '1 h 38 min left', bar: true },
      { cell: 'cw-nu1', name: 'Play Show B', sub: 'S1 · E4 · 45 min', bar: false }
    ]);
    expect(heroText(t)).toEqual({ eyebrow: 'Continue watching', title: 'Started Movie', button: 'Resume' });
  });

  it('with nothing in progress the first next episode is the hero to Play, with its number and length and no progress bar; the rail holds the others', async () => {
    const t = await home({
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu3', Name: 'Another Next', SeriesId: 'sc', SeriesName: 'Show C', ParentIndexNumber: 2, IndexNumber: 1, UserData: { PlayedPercentage: 12, Played: false } })
      ]
    });
    expect(rails(t)[0]).toBe('Continue Watching');
    expect(cells(t)).toEqual([{ cell: 'cw-nu3', name: 'Play Show C', sub: 'S2 · E1 · 45 min', bar: false }]);
    expect(heroText(t)).toEqual({ eyebrow: 'Next episode', title: 'Show B', button: 'Play' });
    expect(t.querySelector('.hero__meta')?.textContent).toBe('The Next One');
    expect(t.querySelector('.hero__progress')?.textContent?.trim()).toBe('S1 · E4 · 45 min');
    expect(t.querySelector('.hero__progress .progress, .hero__progress [role="progressbar"]')).toBe(null);
  });

  it('the hero’s menu on a next episode is the rail’s without Go to show; Remove from Continue Watching makes the following next episode the hero', async () => {
    const t = await home({
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu3', Name: 'Another Next', SeriesId: 'sc', SeriesName: 'Show C', IndexNumber: 1 }),
        episode({ Id: 'nu4', Name: 'A Third', SeriesId: 'sd', SeriesName: 'Show D', IndexNumber: 2 })
      ]
    });
    const body = /** @type {HTMLElement} */ (t.querySelector('.hero__body'));
    body.dispatchEvent(new CustomEvent('vr-heromenu', { bubbles: true, detail: { x: 0, y: 0, rect: body.getBoundingClientRect(), node: body } }));
    m.svelte.flushSync();
    const items = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[role="menuitem"]')]);
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Play from beginning', 'Mark as watched', 'Remove from Continue Watching']);
    // the cells that leave slide out: let each animation end at once (happy-dom never ends one)
    const animate = Element.prototype.animate;
    vi.spyOn(Element.prototype, 'animate').mockImplementation(function (/** @type {any[]} */ ...a) {
      const an = animate.apply(/** @type {any} */ (this), /** @type {any} */ (a));
      queueMicrotask(() => an.finish());
      return an;
    });
    items[2].click();
    await vi.advanceTimersByTimeAsync(1000);
    m.svelte.flushSync();
    expect(heroText(t)).toEqual({ eyebrow: 'Next episode', title: 'Show C', button: 'Play' });
    expect(cells(t).map((c) => c.cell)).toEqual(['cw-nu4']);
  });

  it('with nothing in progress and no next episode the hero is a new title to Play, without the ⋯’s row', async () => {
    const t = await home({});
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

  it('ordered by what was watched last: the next episode of the show finished a moment ago is the hero, an older title in progress follows', async () => {
    const t = await home({
      resume: [
        movie({ Id: 'cw1', Name: 'Started Movie', UserData: at(120, HALF) }),
        movie({ Id: 'cw2', Name: 'Old Movie', UserData: at(3 * 1440, HALF) })
      ],
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu2', Name: 'Another Next', SeriesId: 'sc', SeriesName: 'Show C', IndexNumber: 2 })
      ],
      played: [
        episode({ Id: 'b3', SeriesId: 'sb', IndexNumber: 3, UserData: at(5, { Played: true }) }),
        episode({ Id: 'b2', SeriesId: 'sb', IndexNumber: 2, UserData: at(60, { Played: true }) }),
        episode({ Id: 'c1', SeriesId: 'sc', IndexNumber: 1, UserData: at(2 * 1440, { Played: true }) })
      ]
    });
    expect(heroText(t)).toEqual({ eyebrow: 'Next episode', title: 'Show B', button: 'Play' });
    expect(cells(t).map((c) => c.cell)).toEqual(['cw-cw1', 'cw-nu2', 'cw-cw2']);
    expect(cells(t)[1]).toEqual({ cell: 'cw-nu2', name: 'Play Show C', sub: 'S1 · E2 · 45 min', bar: false });
  });

  it('a title in progress without a date, or a show not among the played episodes, keeps the titles in progress first', async () => {
    const t = await home({
      resume: [movie({ Id: 'cw1', Name: 'Started Movie', UserData: HALF })],
      nextup: [
        episode({ Id: 'nu1', Name: 'The Next One', SeriesId: 'sb', SeriesName: 'Show B', IndexNumber: 4 }),
        episode({ Id: 'nu2', Name: 'Another Next', SeriesId: 'sc', SeriesName: 'Show C', IndexNumber: 2 })
      ],
      played: [episode({ Id: 'b3', SeriesId: 'sb', IndexNumber: 3, UserData: at(5, { Played: true }) })]
    });
    expect(heroText(t)).toEqual({ eyebrow: 'Continue watching', title: 'Started Movie', button: 'Resume' });
    expect(cells(t).map((c) => c.cell)).toEqual(['cw-nu1', 'cw-nu2']);
  });
});
