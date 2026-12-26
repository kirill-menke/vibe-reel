/* The artwork behind a page. Home's hero and the title pages don't draw their
 * own picture on the desktop: they publish it here, keyed by the route they
 * sit in, and components/Backdrop.svelte draws the shown route's one behind
 * the whole window (under the page's scrollbar too), crossfading from page to
 * page.
 *
 *   ART.byKey[routeKey]   { src } — null: none (yet)
 *
 * Publishers: components/DetailHero.svelte, lib/carousel.js (Home's hero). */

/** @typedef {{ src: string | null, owner: number }} PageArt */

export const ART = $state({ byKey: /** @type {Record<string, PageArt>} */ ({}) });

let seq = 0;
/** A publisher's id: two may briefly share a route (Detail's loading hero hands
 * over to the title's), and only the current one may take its picture away. */
export const artOwner = () => ++seq;

/** the route a node sits in @param {Element | null | undefined} node */
export const routeKey = (node) => node?.closest('.route')?.getAttribute('data-key') || '';

/** @param {string} key @param {PageArt} art */
export function setArt(key, art) {
  const was = ART.byKey[key];
  if (was && was.owner === art.owner && was.src === art.src) return;
  ART.byKey = { ...ART.byKey, [key]: art };
}

/** @param {string} key @param {number} owner */
export function dropArt(key, owner) {
  if (ART.byKey[key]?.owner !== owner) return;
  const { [key]: _gone, ...rest } = ART.byKey;
  ART.byKey = rest;
}

/* A lookup page's TMDB backdrop comes as w1280 and TMDB has nothing between
 * that and `original` (often 3840 px, ~6× the bytes): the larger file for a
 * window it would look soft in, else null. */
/** @param {string} src @returns {string | null} */
export function sharper(src) {
  const m = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w1280(\/.+)$/.exec(src);
  return m && innerWidth * (devicePixelRatio || 1) > 1440 ? m[1] + 'original' + m[2] : null;
}

/* How strongly a picture's colours light the page once the picture itself has
 * faded: the same quiet glow for a night scene and a white poster. `luma` is
 * the picture's mean brightness, 0–255. */
/** @param {number} luma @returns {number} an opacity */
export const glowFor = (luma) => Math.min(0.55, Math.max(0.1, 24 / (luma + 14)));

const GLOW_W = 48;
const GLOW_H = 27;
/** The picture's colours as a small, soft canvas; stretched over the window it
 * is the glow. Sets the canvas's own opacity (glowFor).
 * @param {HTMLCanvasElement} cv @param {HTMLImageElement} img */
export function drawGlow(cv, img) {
  const small = document.createElement('canvas');
  small.width = GLOW_W / 4;
  small.height = Math.round(GLOW_H / 4);
  const s = small.getContext('2d', { willReadFrequently: true });
  cv.width = GLOW_W;
  cv.height = GLOW_H;
  const c = cv.getContext('2d');
  if (!s || !c || !img.naturalWidth) return;
  // down to a dozen pixels and up again: the blur, without a filter (Safari has none)
  s.imageSmoothingQuality = 'high';
  s.drawImage(img, 0, 0, small.width, small.height);
  let luma = 90;
  try {
    const px = s.getImageData(0, 0, small.width, small.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    luma = sum / (px.length / 4);
  } catch {
    /* another site's picture (TMDB, TVDB) can be drawn but not read: a middling one */
  }
  c.imageSmoothingQuality = 'high';
  c.drawImage(small, 0, 0, GLOW_W, GLOW_H);
  cv.style.opacity = glowFor(luma).toFixed(3);
}

/* A dark gradient over a wide window shows as bands: a few steps of brightness
 * over hundreds of pixels each. A grain one or two steps strong breaks them. */
const GRAIN = 128;
/** @returns {string} a CSS image, '' without a canvas */
export function grainImage() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = GRAIN;
  const c = cv.getContext('2d');
  if (!c) return '';
  const d = c.createImageData(GRAIN, GRAIN);
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() < 0.5 ? 0 : 255;
    d.data[i + 3] = Math.random() * 9;
  }
  c.putImageData(d, 0, 0);
  return 'url(' + cv.toDataURL('image/png') + ')';
}
