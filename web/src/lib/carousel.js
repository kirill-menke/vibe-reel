/* Web variant of phone/src/lib/carousel.js (swapped in by web/vite.config.js;
 * same exports). The phone's hero is a stack of slides a finger drags through.
 * The web shows one still title (Home.svelte's `slides`), so there is nothing
 * to carry: the pager is inert, and the slide's picture goes to the layer
 * behind the page (lib/backdrop.svelte.js), which draws it when Home shows. */
import { artOwner, dropArt, routeKey, setArt } from './backdrop.svelte.js';

export class HeroCarousel {
  /** @param {{ onsettle?: (i: number) => void, ondominant?: (i: number) => void }} [_cb] */
  constructor(_cb) {}
  /** @param {number} _n @param {number} _index */
  set(_n, _index) {}
  attach() {}
}

/** @param {HTMLElement} node @param {VR.HeroArt} [arg] @returns {import('svelte/action').ActionReturn<VR.HeroArt>} */
export function heroArt(node, arg) {
  const owner = artOwner();
  const key = routeKey(node);
  /** @param {VR.HeroArt} [a] */
  const update = ({ url = null } = {}) => setArt(key, { src: url, owner });
  update(arg);
  return { update, destroy: () => dropArt(key, owner) };
}
