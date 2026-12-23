/* TitleArt.svelte (phone + web): a page's heading is the title's logo where
 * Jellyfin has one, else its name — and the name is in the heading either way
 * (VoiceOver, the back label, the web's ⋯). logo.js loads and measures it
 * (test/tv/logo.test.js); here Image and the canvas are stand-ins. */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { useClock } from '../helpers/time.js';

/** @type {any} */
let m;
/** @type {any} */
let comp = null;
/** @type {any} */
let clock;
/** the pictures asked for: { src, land(), fail() } @type {any[]} */
let asked = [];
/** what the canvas reads back at x, y of the 96 px wide copy: opaque? @type {(x: number, y: number) => boolean} */
let ink = () => true;

const LOGO = { Id: 'm1', ImageTags: { Logo: 't1' } };

beforeEach(async () => {
  clock = useClock();
  asked = [];
  ink = () => true;
  vi.stubGlobal('Image', class {
    naturalWidth = 800;
    naturalHeight = 200;
    src = '';
    decode() {
      return new Promise((res, rej) => asked.push({ src: this.src, land: res, fail: () => rej(new Error('EncodingError')) }));
    }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ ({
    drawImage() {},
    getImageData(/** @type {number} */ _x, /** @type {number} */ _y, /** @type {number} */ w, /** @type {number} */ h) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(x, y)) data.fill(255, (y * w + x) * 4, (y * w + x) * 4 + 4);
      return { data };
    }
  }));
  m = await freshImport({
    storage: { 'reel.server': 'http://jf.test' },
    modules: { svelte: 'node_modules/svelte/src/index-client.js', TitleArt: 'phone/src/components/TitleArt.svelte' }
  });
});
afterEach(() => {
  if (comp) m.svelte.unmount(comp);
  comp = null;
  document.body.innerHTML = '';
});

/** @param {any} props @returns {HTMLElement} the heading */
function show(props) {
  if (comp) m.svelte.unmount(comp);
  comp = m.svelte.mount(m.TitleArt.default, { target: document.body, props: { class: 'detail__title', ...props } });
  m.svelte.flushSync();
  return /** @type {HTMLElement} */ (document.querySelector('h1'));
}
const settle = async () => {
  await clock.tick(0);
  m.svelte.flushSync();
};
const state = (/** @type {HTMLElement} */ h) => ['art', 'wait', 'logo'].filter((s) => h.classList.contains('titleart--' + s));
const picture = (/** @type {HTMLElement} */ h) => h.querySelector('img');

describe('TitleArt', () => {
  it('without a logo it is the name, and nothing is asked for', () => {
    const h = show({ item: { Id: 'm2', ImageTags: {} }, text: 'Iron Tide' });
    expect([h.textContent, h.className.trim(), state(h), asked.length]).toEqual(['Iron Tide', 'titleart detail__title', [], 0]);
    expect(show({ item: null, text: 'Hollow Signal' }).textContent).toBe('Hollow Signal');
  });

  it('a logo that is not there yet: the place is held, the name stays out of sight, then the logo fades in', async () => {
    const h = show({ item: LOGO, text: 'Iron Tide' });
    expect(state(h)).toEqual(['art', 'wait']);
    expect(asked.map((a) => new URL(a.src).pathname)).toEqual(['/Items/m1/Images/Logo']);
    asked[0].land();
    await settle();
    expect(state(h)).toEqual(['art', 'logo']);
    expect([h.textContent, picture(h)?.alt]).toEqual(['Iron Tide', '']);
    expect(Number(h.style.getPropertyValue('--r'))).toBeCloseTo(4, 1);
    expect(Number(h.style.getPropertyValue('--k'))).toBeCloseTo(2, 1);
    expect(h.querySelector('.titleart__box--late')).not.toBe(null);
  });

  it('one shown before is there at once', async () => {
    show({ item: LOGO, text: 'Iron Tide' });
    asked[0].land();
    await settle();
    const h = show({ item: LOGO, text: 'Iron Tide' });
    expect([state(h), asked.length]).toEqual([['art', 'logo'], 1]);
    expect(h.querySelector('.titleart__box--late')).toBe(null);
  });

  it('one that does not load: the name, in the place the logo had', async () => {
    const h = show({ item: LOGO, text: 'Iron Tide' });
    asked[0].fail();
    await settle();
    expect([state(h), h.textContent, picture(h)]).toEqual([['art'], 'Iron Tide', null]);
  });

  it('a slow one: the name after 600 ms, the logo when it lands', async () => {
    const h = show({ item: LOGO, text: 'Iron Tide' });
    await clock.tick(599);
    m.svelte.flushSync();
    expect(state(h)).toEqual(['art', 'wait']);
    await clock.tick(1);
    m.svelte.flushSync();
    expect([state(h), picture(h)]).toEqual([['art'], null]);
    asked[0].land();
    await settle();
    expect(state(h)).toEqual(['art', 'logo']);
  });

  it('a transparent margin is cut off: the picture is laid out larger than its box', async () => {
    // ink in the middle half of the width and the lower half of the height (96 × 24)
    ink = (x, y) => x >= 24 && x < 72 && y >= 12;
    const h = show({ item: LOGO, text: 'Iron Tide' });
    asked[0].land();
    await settle();
    const s = /** @type {HTMLImageElement} */ (picture(h)).style;
    expect([s.left, s.top, s.width, s.height]).toEqual(['-50%', '-100%', '200%', '200%']);
    expect(Number(h.style.getPropertyValue('--r'))).toBeCloseTo(4, 1);
  });
});
