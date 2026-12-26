/* phone/src/lib/keyart.svelte.js + artlight.js — which of a title's posters its
 * page opens on, the colour it lights the page in, and what this iPhone keeps
 * of both. (What needs a real canvas and network runs in e2e 5s-phone-key-art.) */
import { describe, it, expect, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { readJSON } from '../helpers/storage.js';

const DAY = 864e5;
const upright = (matches) => vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {} }));
const load = (kept) => freshImport({ storage: kept ? { 'reel.keyart': JSON.stringify(kept) } : {}, modules: { k: 'phone/src/lib/keyart.svelte.js' } }).then((m) => m.k);
const im = (more = {}) => ({ Url: 'https://image.tmdb.org/t/p/original/a.jpg', Width: 2000, Height: 3000, Language: null, CommunityRating: 5.3, VoteCount: 3, ...more });

/* a 24×36 thumb: grey levels for the clock's strip, the middle and the lower part */
function thumb(top, middle, foot) {
  const px = new Uint8ClampedArray(24 * 36 * 4);
  for (let y = 0; y < 36; y++) px.fill(y < 6 ? top : y < 20 ? middle : foot, y * 96, (y + 1) * 96);
  return px;
}
const DARK = thumb(60, 60, 40);

describe('the choice', () => {
  it('only upright posters without lettering that are sharp enough, eight at most, in TMDB’s order', async () => {
    const { candidates } = await load();
    const ok = Array.from({ length: 9 }, (_, i) => im({ Url: `https://image.tmdb.org/t/p/original/${i}.jpg` }));
    const list = [im({ Language: 'en' }), im({ Width: 3000, Height: 2000 }), im({ Width: 500, Height: 750 }), im({ Url: 'http://omdb.test/a.jpg' }), im({ Url: null }), ...ok];
    expect(candidates(list)).toEqual(ok.slice(0, 8));
  });

  it('what voters liked wins, a glaring one loses to a dark one, a later place counts a little', async () => {
    const { score } = await load();
    const liked = im({ VoteCount: 8, CommunityRating: 8 });
    expect(score(liked, DARK, 3)).toBeGreaterThan(score(im(), DARK, 0));
    expect(score(im(), DARK, 0)).toBeGreaterThan(score(im(), DARK, 1));
    // white behind the clock, or behind the title and Play, outweighs the votes
    expect(score(liked, thumb(250, 60, 40), 0)).toBeLessThan(score(im(), DARK, 0));
    expect(score(liked, thumb(60, 60, 250), 0)).toBeLessThan(score(im(), DARK, 0));
    expect(score(im({ Width: 900 }), DARK, 0)).toBeLessThan(score(im(), DARK, 0));
  });
});

describe('the light', () => {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const rgb = (s) => s.match(/\d+/g).map(Number);
  const text = [243, 239, 230]; // --text
  const contrast = (alpha, bg) => (lum(text.map((v, i) => alpha * v + (1 - alpha) * bg[i])) + 0.05) / (lum(bg) + 0.05);

  it('any picture’s colour is dark enough to read on: dimmed and faint text keep 4.5:1', async () => {
    const { shade } = await import('../../phone/src/lib/artlight.js');
    for (const c of [[255, 255, 255], [128, 128, 128], [255, 220, 0], [0, 255, 90], [80, 160, 255], [255, 60, 40], [200, 120, 220]]) {
      const bg = rgb(shade(c));
      expect(contrast(0.8, bg)).toBeGreaterThan(4.5); // look.css --text-dim on a lit page
      expect(contrast(0.68, bg)).toBeGreaterThan(4.5); // … and --text-faint
      const [hi, mid, lo] = c.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
      expect(bg[hi] >= bg[mid] && bg[mid] >= bg[lo]).toBe(true); // the same hue
    }
    expect(rgb(shade([20, 10, 12]))).toEqual([20, 10, 12]); // dark already: left alone
  });

  it('a few colourful pixels outweigh a grey field', async () => {
    const { average } = await import('../../phone/src/lib/artlight.js');
    const px = new Uint8ClampedArray(10 * 4).fill(120);
    px.set([220, 20, 20, 255], 0);
    const [r, g] = average(px, 10, 0, 1);
    expect(r).toBeGreaterThan(g + 40);
  });
});

describe('what this iPhone keeps', () => {
  const today = () => Math.floor(Date.now() / DAY);

  it('a kept choice is there at once and asks nobody; a title that had none is asked again after two weeks', async () => {
    upright(true);
    const k = await load([['a', 'https://x.test/t/p/original/a.jpg', 'rgb(1 2 3)', 100], ['b', null, null, today() - 3], ['c', null, null, today() - 20]]);
    const fetched = vi.fn(() => Promise.reject(new TypeError('offline')));
    vi.stubGlobal('fetch', fetched);
    expect(k.keyArt('a')).toMatchObject({ url: 'https://x.test/t/p/original/a.jpg', tint: 'rgb(1 2 3)' });
    await k.askKeyArt('a');
    await k.askKeyArt('b');
    expect(fetched).not.toHaveBeenCalled();
    await k.askKeyArt('c');
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it('a failure holds for now only: the page goes on without, what was kept stays kept', async () => {
    upright(true);
    const kept = [['a', 'https://x.test/t/p/original/a.jpg', 'rgb(1 2 3)', 100]];
    const k = await load(kept);
    k.noKeyArt('a'); // its picture didn't load
    expect(k.keyArt('a')).toMatchObject({ url: null, tint: 'rgb(1 2 3)' });
    k.noKeyArt('z');
    expect(k.keyArt('z')).toMatchObject({ url: null });
    expect(readJSON('reel.keyart')).toEqual(kept);
  });

  it('an answer that comes too late changes no page: it is written down, for the next one that asks', async () => {
    upright(true);
    vi.useFakeTimers();
    const k = await load();
    const fetched = vi.fn(() => new Promise((ok) => setTimeout(() => ok(new Response('{"Images":[]}')), 4000)));
    vi.stubGlobal('fetch', fetched);
    const asked = k.askKeyArt('a');
    expect(k.keyArt('a')).toBe(undefined);
    await vi.advanceTimersByTimeAsync(2500);
    expect(k.keyArt('a')).toMatchObject({ url: null, day: 0 });
    await vi.advanceTimersByTimeAsync(1500);
    await asked;
    expect(k.keyArt('a').day).toBe(0);
    expect(readJSON('reel.keyart')).toEqual([['a', null, null, today()]]);
    await k.askKeyArt('a');
    expect(k.keyArt('a')).toEqual({ url: null, tint: null, day: today() });
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('the oldest go first once there are more than 400, and a broken store is an empty one', async () => {
    upright(true);
    const many = Array.from({ length: 420 }, (_, i) => ['i' + i, null, null, today()]);
    const k = await load(many);
    k.noKeyArt('new');
    const ids = readJSON('reel.keyart').map((e) => e[0]);
    expect([ids.length, ids[0], ids.at(-1)]).toEqual([400, 'i20', 'i419']);
    localStorage.setItem('reel.keyart', '{nope');
    const again = (await freshImport({ storage: { 'reel.keyart': '{nope' }, modules: { k: 'phone/src/lib/keyart.svelte.js' } })).k;
    expect(again.keyArt('a')).toBe(undefined);
  });

  it('held sideways nothing is asked', async () => {
    upright(false);
    const k = await load();
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    await k.askKeyArt('a');
    expect([fetched.mock.calls.length, k.keyArt('a'), k.upright()]).toEqual([0, undefined, false]);
  });

  it('an episode and a season wear their show’s', async () => {
    const { artId } = await load();
    expect([{ Id: 'm', Type: 'Movie' }, { Id: 'e', Type: 'Episode', SeriesId: 's' }, { Id: 'n', Type: 'Season', SeriesId: 's' }, null].map(artId)).toEqual(['m', 's', 's', null]);
  });
});
