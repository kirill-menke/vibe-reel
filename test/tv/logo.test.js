/* logo.js (TV): which logo a title wears, and how a measured one is shown —
 * trimmed, at one visual weight, and bright enough on a dark scrim. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

/** @type {typeof import('../../src/lib/logo.js')} */
let L;
/** What the canvas reads back: [r, g, b, a] at x, y of the 96 px wide copy. @type {(x: number, y: number, h: number) => number[]} */
let pixel;
/** The picture behind the next load. */
let art = { w: 800, h: 200, ok: true };
let decodes = 0;

/* A new session: the cache of measured logos is a module's. */
async function session() {
  vi.resetModules();
  const { cfg } = await import('../../src/lib/config.js');
  cfg.server = 'http://jf.test';
  L = await import('../../src/lib/logo.js');
}

beforeEach(async () => {
  await session();
  decodes = 0;
  vi.stubGlobal('Image', class {
    naturalWidth = art.w;
    naturalHeight = art.h;
    src = '';
    decode() {
      decodes++;
      return art.ok ? Promise.resolve() : Promise.reject(new Error('EncodingError'));
    }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ ({
    drawImage() {},
    getImageData(_x, _y, w, h) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(pixel(x, y, h), (y * w + x) * 4);
      return { data };
    }
  }));
});

const WHITE = [255, 255, 255, 255];
const load = (over, px) => {
  art = { w: 800, h: 200, ok: true, ...over };
  pixel = px || (() => WHITE);
  return L.loadLogo('http://jf.test/logo');
};

describe('logoUrl', () => {
  it('the title’s own, as WebP and no larger than it is shown', () => {
    const u = new URL(L.logoUrl({ Id: 'm1', ImageTags: { Logo: 't1' } }));
    expect(u.pathname).toBe('/Items/m1/Images/Logo');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ tag: 't1', maxWidth: '800', format: 'Webp' });
  });
  it('an episode wears its series’', () => {
    const u = new URL(L.logoUrl({ Id: 'e1', ImageTags: {}, ParentLogoItemId: 's1', ParentLogoImageTag: 't2' }));
    expect([u.pathname, u.searchParams.get('tag')]).toEqual(['/Items/s1/Images/Logo', 't2']);
  });
  it.each([[null], [undefined], [{ Id: 'm1' }], [{ Id: 'e1', ParentLogoItemId: 's1' }]])('none: %j', (item) => {
    expect(L.logoUrl(item)).toBe(null);
  });
});

describe('loadLogo', () => {
  it('one without a margin is shown whole, a bright one as it is', async () => {
    const l = await load({});
    expect(l).toMatchObject({ view: null, lift: 1 });
    expect(l.w / l.h).toBeCloseTo(4, 1);
  });

  it('every shape covers about the same area, inside the box a hero has for it', async () => {
    const line = await load({ w: 1200, h: 100 });
    expect(line.w).toBe(660);
    expect(line.h).toBe(55);
    await session();
    const badge = await load({ w: 500, h: 500 });
    expect([badge.w, badge.h]).toEqual([190, 190]);
    await session();
    const usual = await load({ w: 800, h: 300 });
    expect(usual.w * usual.h).toBeGreaterThan(60000);
    expect(usual.w * usual.h).toBeLessThan(64000);
  });

  it('a transparent margin is cut off, and the size is that of what is left', async () => {
    // the drawing fills the middle half of the width
    const l = await load({ w: 800, h: 200 }, (x) => (x >= 24 && x < 72 ? WHITE : [0, 0, 0, 0]));
    expect(l.view).toBe('inset(0.0% 25.0% 0.0% 25.0%)');
    expect(l.w / l.h).toBeCloseTo(2, 1);
  });

  it('a faint haze around it is margin, not drawing', async () => {
    const l = await load({}, (x) => (x >= 24 && x < 72 ? WHITE : [255, 255, 255, 20]));
    expect(l.view).toBe('inset(0.0% 25.0% 0.0% 25.0%)');
  });

  it('a dark one is lifted, a black one no further than twice', async () => {
    const dim = await load({}, () => [110, 110, 110, 255]);
    expect(dim.lift).toBeGreaterThan(1);
    expect(dim.lift).toBeLessThan(2);
    await session();
    expect((await load({}, () => [0, 0, 0, 255])).lift).toBe(2);
  });

  it('no url, a picture that fails, an empty one: null, so the name is written instead', async () => {
    expect(await L.loadLogo(null)).toBe(null);
    expect(await load({ ok: false })).toBe(null);
    expect(L.logoNow('http://jf.test/logo')).toBe(null);
    await session();
    expect(await load({}, () => [0, 0, 0, 0])).toBe(null);
  });

  it('is fetched and measured once a session', async () => {
    expect(L.logoNow('http://jf.test/logo')).toBe(undefined);
    const [a, b] = await Promise.all([load({}), L.loadLogo('http://jf.test/logo')]);
    expect(a).toBe(b);
    expect(await L.loadLogo('http://jf.test/logo')).toBe(a);
    expect(L.logoNow('http://jf.test/logo')).toBe(a);
    expect(decodes).toBe(1);
  });
});
