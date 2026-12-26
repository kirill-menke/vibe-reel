/* The artwork behind the page (web/src/lib/backdrop.svelte.js, components/
 * Backdrop.svelte) and its publishers: Home's hero (the web's lib/carousel.js)
 * and the title pages (the web's components/DetailHero.svelte). */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { ART, artOwner, setArt, dropArt, sharper, glowFor } from '../../web/src/lib/backdrop.svelte.js';
import { heroArt } from '../../web/src/lib/carousel.js';
import Backdrop from '../../web/src/components/Backdrop.svelte';
import DetailHero from '../../web/src/components/DetailHero.svelte';
import { R, switchTab, top } from '../../phone/src/lib/router.svelte.js';

/** @type {any[]} */
let comps = [];
/** every picture asked for, with its decode in the test's hands
 * @type {{ src: string, fetchPriority: string, ok: () => void, fail: () => void }[]} */
let asked = [];
beforeEach(() => {
  asked = [];
  ART.byKey = {};
  R.booted = true;
  switchTab('home');
  vi.useFakeTimers();
  // what is on the page when, not how it fades (happy-dom's animations reject on unmount)
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      fetchPriority = '';
      naturalWidth = 0;
      ok = () => {};
      fail = () => {};
      constructor() {
        asked.push(/** @type {any} */ (this));
      }
      decode() {
        return new Promise((res, rej) => {
          this.ok = () => res(undefined);
          this.fail = () => rej(new Error('EncodingError'));
        });
      }
    }
  );
});
afterEach(() => {
  for (const c of comps) unmount(c);
  comps = [];
  vi.useRealTimers();
  document.body.innerHTML = '';
});

/** @param {string} key */
function route(key) {
  const r = document.createElement('div');
  r.className = 'route';
  r.dataset.key = key;
  r.innerHTML = '<main class="screen"></main>';
  document.body.append(r);
  return /** @type {HTMLElement} */ (r.firstElementChild);
}
/** @param {any} C @param {HTMLElement} target @param {Record<string, any>} [props] */
function put(C, target, props = {}) {
  const c = mount(C, { target, props });
  comps.push(c);
  flushSync();
  return c;
}
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
};
/** the pictures on the page that aren't on their way out */
const pics = () => [...document.querySelectorAll('.wback__pic:not([inert]) > img')].map((i) => i.getAttribute('src'));

describe('what a page publishes', () => {
  it('only the current publisher of a route may take its picture away', () => {
    const loading = artOwner();
    const title = artOwner();
    setArt('detail-1', { src: null, owner: loading });
    setArt('detail-1', { src: 'http://web.test/a.jpg', owner: title }); // the title replaced its loading page
    dropArt('detail-1', loading); // …whose cleanup comes late
    expect(ART.byKey['detail-1'].src).toBe('http://web.test/a.jpg');
    dropArt('detail-1', title);
    expect(ART.byKey['detail-1']).toBeUndefined();
  });

  it('Home’s hero publishes its title’s backdrop under Home’s route, and follows it', () => {
    const node = document.createElement('div');
    route('home-1').append(node);
    const a = heroArt(node, { url: 'http://web.test/one.jpg', blur: null, hash: null });
    expect(ART.byKey['home-1'].src).toBe('http://web.test/one.jpg');
    a?.update?.({ url: null, blur: null, hash: null });
    expect(ART.byKey['home-1'].src).toBe(null);
    a?.destroy?.();
    expect(ART.byKey['home-1']).toBeUndefined();
  });

  it('a title page publishes its backdrop, and none while its item loads', () => {
    put(DetailHero, route('detail-2'), { src: 'http://web.test/film.jpg' });
    expect(ART.byKey['detail-2'].src).toBe('http://web.test/film.jpg');
    put(DetailHero, route('detail-3'), { src: 'http://web.test/film.jpg', skeleton: true });
    expect(ART.byKey['detail-3'].src).toBe(null);
  });
});

describe('the layer behind the pages', () => {
  it('loads the shown page’s picture only, at high priority, and shows it once decoded', async () => {
    setArt(top('home').key, { src: 'http://web.test/home.jpg', owner: artOwner() });
    setArt(top('movies').key, { src: 'http://web.test/movies.jpg', owner: artOwner() });
    put(Backdrop, document.body);
    expect(asked.map((x) => [x.src, x.fetchPriority])).toEqual([['http://web.test/home.jpg', 'high']]);
    expect(pics()).toEqual([]);
    asked[0].ok();
    await settle();
    expect(pics()).toEqual(['http://web.test/home.jpg']);
    switchTab('movies');
    flushSync();
    expect(asked.map((x) => x.src)).toEqual(['http://web.test/home.jpg', 'http://web.test/movies.jpg']);
  });

  it('keeps the last page’s picture for a few frames only while the next one decodes', async () => {
    setArt(top('home').key, { src: 'http://web.test/home.jpg', owner: artOwner() });
    setArt(top('movies').key, { src: 'http://web.test/movies.jpg', owner: artOwner() });
    put(Backdrop, document.body);
    asked[0].ok();
    await settle();
    switchTab('movies');
    flushSync();
    await vi.advanceTimersByTimeAsync(150);
    flushSync();
    expect(pics()).toEqual(['http://web.test/home.jpg']); // a cached one would cross straight over
    await vi.advanceTimersByTimeAsync(60);
    flushSync();
    expect(pics()).toEqual([]); // another title's picture under this page's name: gone
    asked[1].ok();
    await settle();
    expect(pics()).toEqual(['http://web.test/movies.jpg']);
  });

  it('the same picture on the next page (Home’s hero → its title page) stays as it is', async () => {
    setArt(top('home').key, { src: 'http://web.test/film.jpg', owner: artOwner() });
    put(Backdrop, document.body);
    asked[0].ok();
    await settle();
    const img = document.querySelector('.wback__pic > img');
    switchTab('movies'); // …mounts, loads, then knows its picture
    flushSync();
    await vi.advanceTimersByTimeAsync(120);
    setArt(top('movies').key, { src: 'http://web.test/film.jpg', owner: artOwner() });
    flushSync();
    await vi.advanceTimersByTimeAsync(1000);
    flushSync();
    expect(document.querySelector('.wback__pic > img')).toBe(img);
    expect(asked).toHaveLength(1);
  });

  it('a picture the page has scrolled past does not come back for the next page', async () => {
    vi.stubGlobal('innerHeight', 1000);
    const scroller = route('home-1');
    setArt(top('home').key, { src: 'http://web.test/home.jpg', owner: artOwner() });
    put(Backdrop, document.body, { scroller });
    asked[0].ok();
    await settle();
    scroller.scrollTop = 900;
    scroller.dispatchEvent(new Event('scroll'));
    switchTab('movies');
    flushSync();
    await settle();
    expect(document.querySelector('.wback__pic')).toBeNull(); // no hold, no fade
  });

  it('a page without artwork, or with a broken one, stands on black', async () => {
    setArt(top('home').key, { src: 'http://web.test/broken.jpg', owner: artOwner() });
    put(Backdrop, document.body);
    asked[0].fail();
    await settle();
    expect(pics()).toEqual([]);
    expect(document.querySelector('.wback__scrim--on')).toBeNull();
  });

  it('the picture goes as the page scrolls, and is not painted at all under the first screen', async () => {
    vi.stubGlobal('innerHeight', 1000);
    const scroller = route('home-1');
    setArt(top('home').key, { src: 'http://web.test/home.jpg', owner: artOwner() });
    put(Backdrop, document.body, { scroller });
    asked[0].ok();
    await settle();
    const el = /** @type {HTMLElement} */ (document.querySelector('.wback__pics'));
    const at = (/** @type {number} */ y) => {
      scroller.scrollTop = y;
      scroller.dispatchEvent(new Event('scroll'));
      return [Number(el.style.opacity), el.style.visibility];
    };
    expect(at(0)).toEqual([1, '']);
    expect(at(310)[0]).toBeCloseTo(0.5, 2);
    expect(at(700)).toEqual([0, 'hidden']);
    expect(at(0)).toEqual([1, '']);
  });
});

describe('sharper (E-02)', () => {
  const W1280 = 'https://image.tmdb.org/t/p/w1280/abc.jpg';
  it('the original of a TMDB backdrop for a window over 1440 device px, nothing else', () => {
    vi.stubGlobal('devicePixelRatio', 1.25);
    vi.stubGlobal('innerWidth', 2048);
    expect(sharper(W1280)).toBe('https://image.tmdb.org/t/p/original/abc.jpg');
    expect(sharper('https://artworks.thetvdb.com/banners/x.jpg')).toBe(null);
    vi.stubGlobal('innerWidth', 1152); // 1440 device px
    expect(sharper(W1280)).toBe(null);
  });
});

describe('the glow', () => {
  it('is as quiet behind a white poster as behind a night scene', () => {
    const lit = (/** @type {number} */ luma) => glowFor(luma) * luma;
    for (const luma of [20, 60, 120, 200, 250]) expect(lit(luma), 'luma ' + luma).toBeLessThan(26);
    expect(glowFor(0)).toBeLessThanOrEqual(0.55);
  });
});
