/* Title logos ("clear art") for the heroes and the TV's player: Jellyfin has one for every title
 * TMDB or fanart.tv has drawn. They arrive as they were uploaded — some with a margin, some dark on
 * transparent, from 1:1 badges to 12:1 lines — so each is measured once, on a canvas, and shown
 * trimmed, at the same visual weight as the others and bright enough to read on a dark scrim.
 *
 * The box is the TV's; phone and web take a logo's shape from it and size it in CSS
 * (phone/src/components/TitleArt.svelte). */
import { qs } from './api.js';
import { cfg } from './config.js';

/** An episode wears its series' logo.
 * @param {VR.LogoSource | null | undefined} item @returns {string | null} */
export function logoUrl(item) {
  if (!item) return null;
  const own = item.ImageTags?.Logo;
  const id = own ? item.Id : item.ParentLogoItemId;
  const tag = own || item.ParentLogoImageTag;
  return id && tag ? cfg.server + '/Items/' + id + '/Images/Logo' + qs({ tag, maxWidth: 800, quality: 90, format: 'Webp' }) : null;
}

const AREA = 62000;   // px² a logo covers, whatever its shape …
const MAX_W = 660;    // … within this box
const MAX_H = 190;
const DARK = 0.3;     // mean linear luminance a logo is lifted to

/** Size, margin and brightness of a decoded logo.
 * @param {HTMLImageElement} im @returns {VR.TitleLogo} */
function measure(im) {
  const W = 96;
  const H = Math.max(1, Math.round((W * im.naturalHeight) / im.naturalWidth));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
  g.drawImage(im, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  let alpha = 0;
  let light = 0;
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0, o = 0; y < H; y++) {
    for (let x = 0; x < W; x++, o += 4) {
      const a = d[o + 3] / 255;
      if (a <= 0.12) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      alpha += a;
      light += a * (0.2126 * (d[o] / 255) ** 2.2 + 0.7152 * (d[o + 1] / 255) ** 2.2 + 0.0722 * (d[o + 2] / 255) ** 2.2);
    }
  }
  if (x1 < 0) throw new Error('empty logo');
  const ratio = ((x1 - x0 + 1) / W) * im.naturalWidth / (((y1 - y0 + 1) / H) * im.naturalHeight);
  let w = Math.min(MAX_W, Math.sqrt(AREA * ratio));
  if (w / ratio > MAX_H) w = MAX_H * ratio;
  const pct = (/** @type {number} */ n) => (100 * n).toFixed(1) + '%';
  const margin = x0 + y0 + (W - 1 - x1) + (H - 1 - y1) > 4;
  const lum = light / alpha;
  return {
    src: im.src,
    w: Math.round(w),
    h: Math.round(w / ratio),
    view: margin ? `inset(${pct(y0 / H)} ${pct((W - 1 - x1) / W)} ${pct((H - 1 - y1) / H)} ${pct(x0 / W)})` : null,
    lift: lum < DARK ? +Math.min(2, (DARK / Math.max(lum, 0.01)) ** (1 / 2.2)).toFixed(2) : 1
  };
}

/** url → its logo, or null for one that didn't load. @type {Map<string, VR.TitleLogo | null>} */
const ready = new Map();
/** @type {Map<string, Promise<VR.TitleLogo | null>>} */
const loading = new Map();

/** The logo if it was loaded before, null if it failed, undefined if nobody asked yet.
 * @param {string} url @returns {VR.TitleLogo | null | undefined} */
export const logoNow = (url) => ready.get(url);

/** Fetch, decode and measure a logo (once per session).
 * @param {string | null} url @returns {Promise<VR.TitleLogo | null>} */
export function loadLogo(url) {
  if (!url) return Promise.resolve(null);
  const had = ready.get(url);
  if (had !== undefined) return Promise.resolve(had);
  let p = loading.get(url);
  if (!p) {
    const im = new Image();
    im.crossOrigin = 'anonymous';   // the canvas is read back
    im.src = url;
    p = im
      .decode()
      .then(() => measure(im))
      .catch(/** @returns {null} */ () => null)
      .then((l) => {
        ready.set(url, l);
        loading.delete(url);
        return l;
      });
    loading.set(url, p);
  }
  return p;
}
