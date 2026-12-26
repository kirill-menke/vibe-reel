/* The light a picture throws on the page under it: its own colour, dark enough
 * to read on, taken from a handful of its pixels.
 *
 *   lightOf(url, w, h)   Promise<'rgb(…)' | null> of a small rendition (null:
 *                        it didn't load); asked once per url and session
 *   lightOfHash(hash)    the same from a blurhash, at once
 *   use:lit={colour}     the page the node is on stands in it: --tint on its
 *                        route, which look.css paints (.detail__light, the hero's
 *                        foot, the zoom's overlay). Null: the plain page
 *   shade / average / luma   the sums, for keyart.svelte.js
 *
 * A canvas can only be read when the picture came with CORS, and TMDB sends its
 * header only to a request that asked for it: a rendition an <img> has already
 * put in the HTTP cache without one fails here. So every url read this way is a
 * size nothing else shows (thumbOf()). */
import { drawBlurhash } from './blurhash.js';

/* The most luminance a light may have: on it a lit page's --text-dim keeps
 * 6.2:1 and its --text-faint 4.6:1 (look.css), whatever the hue. */
const MOST = 0.045;

/** @type {(v: number) => number} */
const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** @type {(v: number) => number} */
const encoded = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** The same hue with at most `MOST` luminance: a yellow is far brighter than a
 * blue of the same HSL lightness, so the scaling is done in linear light.
 * @param {number[]} rgb 0–255 @returns {string} 'rgb(r g b)' */
export function shade(rgb) {
  const [r, g, b] = rgb.map(linear);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = Math.min(1, MOST / (y || 1));
  return `rgb(${[r, g, b].map((v) => encoded(v * k)).join(' ')})`;
}

/** The colour of rows y0…y1. Colourful pixels count for more, or most pictures
 * average out to mud.
 * @param {ArrayLike<number>} px RGBA, `w` wide @param {number} w @param {number} y0 @param {number} y1 @returns {number[]} */
export function average(px, w, y0, y1) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 4 * w * y0; i < 4 * w * y1; i += 4) {
    const k = 0.02 + (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2])) / 255;
    r += px[i] * k;
    g += px[i + 1] * k;
    b += px[i + 2] * k;
    n += k;
  }
  return [r / n, g / n, b / n];
}

/** How bright rows y0…y1 are, 0–1.
 * @param {ArrayLike<number>} px RGBA, `w` wide @param {number} w @param {number} y0 @param {number} y1 */
export function luma(px, w, y0, y1) {
  let s = 0;
  for (let i = 4 * w * y0; i < 4 * w * y1; i += 4) s += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  return s / (255 * w * (y1 - y0));
}

/** The picture's pixels on a w×h canvas. Rejects when it doesn't load.
 * @param {string} url @param {number} w @param {number} h @returns {Promise<Uint8ClampedArray>} */
export async function pixels(url, w, h) {
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.src = url;
  await im.decode();
  return read(w, h, (g) => g.drawImage(im, 0, 0, w, h));
}

/** @param {number} w @param {number} h @param {(g: CanvasRenderingContext2D) => unknown} draw */
function read(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
  draw(g);
  return g.getImageData(0, 0, w, h).data;
}

/** A rendition of `url` that no tile shows, small enough to read: TMDB's w92.
 * The other hosts' caches keep the two answers apart (Vary: Origin) or have one.
 * @param {string} url */
export const thumbOf = (url) => url.replace(/(\/t\/p\/)[^/]+\//, '$1w92/');

/** @type {Map<string, Promise<string | null>>} */
const lights = new Map();
/** @param {string | null | undefined} url @returns {Promise<string | null>} */
export function lightOf(url) {
  if (!url) return Promise.resolve(null);
  let p = lights.get(url);
  if (!p) {
    p = pixels(thumbOf(url), 16, 24).then(
      (px) => shade(average(px, 16, 0, 24)),
      /** @returns {null} */
      () => (lights.delete(url), null) // no connection, perhaps: asked again next time
    );
    lights.set(url, p);
  }
  return p;
}

/** @type {Map<string, string | null>} */
const hashes = new Map();
/** @param {string | null | undefined} hash @returns {string | null} */
export function lightOfHash(hash) {
  if (!hash) return null;
  let c = hashes.get(hash);
  if (c === undefined) {
    const cv = document.createElement('canvas');
    c = drawBlurhash(cv, hash, 12, 8) ? shade(average(/** @type {CanvasRenderingContext2D} */ (cv.getContext('2d')).getImageData(0, 0, 12, 8).data, 12, 3, 8)) : null;
    hashes.set(hash, c);
  }
  return c;
}

/** @param {HTMLElement} node @param {string | null | undefined} colour @returns {import('svelte/action').ActionReturn<string | null | undefined>} */
export function lit(node, colour) {
  const route = /** @type {HTMLElement | null} */ (node.closest('.route'));
  const set = (/** @type {string | null | undefined} */ c) => route?.style.setProperty('--tint', c || '');
  set(colour);
  return { update: set };
}
