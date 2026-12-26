/* Key art: the upright picture Home's slides and the title pages open on.
 *
 * Jellyfin keeps one backdrop per title, 16:9: a phone held upright shows the
 * middle third of it, blown up. TMDB also has posters without any lettering,
 * and Jellyfin lists them to every signed-in user (/Items/{id}/RemoteImages:
 * 1–6 KB, ~20 ms once the server has asked TMDB). One of those — 2:3, the shape
 * of the poster that was tapped — fills the width at its full sharpness, under
 * the title's own logo. A phone held sideways and a title without one keep the
 * backdrop.
 *
 *   artId(item)      the title whose art an item wears: a season's and an
 *                    episode's is their show's
 *   keyArt(id)       what is known: { url, tint } — url null: there is none —
 *                    or undefined while nobody knows yet. Reactive.
 *   askKeyArt(id)    a page that shows it is up: look it up, once. Without an
 *                    answer within DEADLINE there is none for now; one that comes
 *                    later is for the next page that asks, so none changes its
 *                    picture while somebody looks at it
 *   noKeyArt(id)     its picture didn't load: the backdrop, until the next start
 *   heroSize(url)    the rendition for a screen's width; blurSize(url) a small one
 *   upright()        the phone is held so that key art fits. Reactive.
 *
 * Which poster: the first eight are weighed on a 24×36 thumb (score()) — what
 * TMDB's voters liked, less glare where the status bar and the title stand. The
 * choice is kept on this iPhone with the colour of the picture's lower part
 * (`reel.keyart`), so the next visit has both before its first frame.
 *
 * Nothing runs when this module loads: Home and the title pages are shared with
 * the web build, which must be able to drop it. */
import { SvelteMap } from 'svelte/reactivity';
import { api, qs } from '$lib/api.js';
import { pixels, average, luma, shade } from './artlight.js';

const KEY = 'reel.keyart';
const KEEP = 400; // titles remembered
const AGAIN = 14; // days until a title without one is asked again
const DEADLINE = 2500; // ms a page waits before it settles for the backdrop
const SHAPE = '(orientation: portrait) and (max-width: 540px)';

const today = () => Math.floor(Date.now() / 864e5);
/** @param {string} url TMDB's …/t/p/original/x.jpg @param {string} size */
const sized = (url, size) => url.replace('/original/', '/' + size + '/');
/** @param {string} url */
export const heroSize = (url) => sized(url, innerWidth * (devicePixelRatio || 1) > 900 ? 'w1280' : 'w780');
/** @param {string} url */
export const blurSize = (url) => sized(url, 'w185');

/** @param {{ Id?: string | null, Type?: string | null, SeriesId?: string | null } | null | undefined} item @returns {string | null} */
export const artId = (item) => (item && (item.Type === 'Episode' || item.Type === 'Season' ? item.SeriesId : item.Id)) || null;

/* ------------------------------------------------------- what is known ---- */

/** @type {{ known: SvelteMap<string, VR.KeyArt>, readonly upright: boolean } | undefined} */
let box;
function state() {
  if (box) return box;
  /** @type {SvelteMap<string, VR.KeyArt>} */
  const known = new SvelteMap();
  try {
    for (const [id, url, tint, day] of JSON.parse(localStorage.getItem(KEY) || '[]')) known.set(id, { url, tint, day });
  } catch {}
  const mq = matchMedia(SHAPE);
  let up = $state(mq.matches);
  mq.addEventListener('change', () => (up = mq.matches));
  return (box = {
    known,
    get upright() {
      return up;
    }
  });
}

export const upright = () => state().upright;

/** @param {string | null | undefined} id @returns {VR.KeyArt | undefined} */
export const keyArt = (id) => (id ? state().known.get(id) : undefined);

/** @param {string} id @param {VR.KeyArt} art */
function keep(id, art) {
  const { known } = state();
  known.delete(id); // to the end: the oldest go first
  known.set(id, art);
  save();
}
function save() {
  const { known } = state();
  const list = [];
  for (const [k, a] of known) {
    const w = a.day ? a : a.was; // day 0 holds for now only: what is known otherwise stays written down
    if (w) list.push([k, w.url, w.tint, w.day]);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-KEEP)));
  } catch {}
}

/* -------------------------------------------------------------- asking ---- */

/** @type {Map<string, Promise<unknown>>} */
const asking = new Map();

/** @param {string | null | undefined} id @returns {Promise<unknown>} */
export function askKeyArt(id) {
  if (!id || !upright()) return Promise.resolve();
  const have = keyArt(id);
  if (have?.due) return Promise.resolve(keep(id, /** @type {VR.KeyArt} */ (have.was)));
  if (have && (have.url || today() - have.day < AGAIN)) return Promise.resolve();
  let p = asking.get(id);
  if (!p) {
    let late = false;
    const t = setTimeout(() => ((late = true), noKeyArt(id)), DEADLINE);
    p = find(id)
      .then(
        (art) => {
          if (!late) return keep(id, art);
          Object.assign(/** @type {VR.KeyArt} */ (keyArt(id)), { was: art, due: true }); // nobody is told
          save();
        },
        () => late || noKeyArt(id)
      )
      .finally(() => (clearTimeout(t), asking.delete(id)));
    asking.set(id, p);
  }
  return p;
}

/** @param {string} id */
export function noKeyArt(id) {
  const had = keyArt(id);
  keep(id, { url: null, tint: had?.tint ?? null, day: 0, was: had?.day ? had : had?.was });
}

/** @param {string} id @returns {Promise<VR.KeyArt>} */
async function find(id) {
  /** @type {Jf.RemoteImageResult} */
  const r = await api('/Items/' + id + '/RemoteImages' + qs({ type: 'Primary', providerName: 'TheMovieDb' }));
  const list = candidates(r.Images || []);
  if (!list.length) return { url: null, tint: null, day: today() };
  const seen = await Promise.all(list.map((im) => pixels(sized(/** @type {string} */ (im.Url), 'w92'), W, H).catch(/** @returns {null} */ () => null)));
  let best = -1, top = -Infinity;
  seen.forEach((px, i) => {
    const s = px ? score(list[i], px, i) : -Infinity;
    if (s > top) (top = s), (best = i);
  });
  if (best < 0) throw new Error('no thumb loaded');
  return { url: /** @type {string} */ (list[best].Url), tint: shade(average(/** @type {Uint8ClampedArray} */ (seen[best]), W, 20, H)), day: today() };
}

/* ------------------------------------------------------------ choosing ---- */

const W = 24, H = 36; // the thumb score() reads

/** The posters without lettering (TMDB gives them no language), 2:3 and sharp enough.
 * @param {Jf.RemoteImageInfo[]} images TMDB's order: best liked first @returns {Jf.RemoteImageInfo[]} */
export function candidates(images) {
  return images
    .filter((i) => {
      const r = (i.Width || 0) / (i.Height || 1);
      return !i.Language && i.Url?.includes('/t/p/original/') && (i.Width || 0) >= 780 && r > 0.6 && r < 0.75;
    })
    .slice(0, 8);
}

/** @param {Jf.RemoteImageInfo} im @param {ArrayLike<number>} px its 24×36 thumb @param {number} at its place in TMDB's order */
export function score(im, px, at) {
  /* the clock and the bell stand on the top sixth, the title and Play on the lower half */
  const glare = Math.max(0, luma(px, W, 0, 6) - 0.7) * 1.2 + Math.max(0, luma(px, W, 20, H) - 0.62) * 1.6 + Math.max(0, luma(px, W, 0, H) - 0.62) * 1.5;
  return Math.min(im.VoteCount || 0, 8) * 0.02 + (im.CommunityRating || 0) * 0.012 - glare - at * 0.03 - ((im.Width || 0) < 1000 ? 0.12 : 0);
}
