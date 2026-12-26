/* Home's hero shows its title's facts and synopsis (components/HeroFacts.svelte).
 * The shared markup can't grow them, so Home.svelte's web branch says which
 * item the hero holds (a HERO_ITEM event on its page, null for none) and this
 * mounts them into the hero's text column. Started once from main.js. */
import { mount, unmount } from 'svelte';
import HeroFacts from '../components/HeroFacts.svelte';

export const HERO_ITEM = 'vr-hero';

/** @type {Record<string, any> | null} */
let shown = null;

/** @param {Event} e */
function show(e) {
  const item = /** @type {CustomEvent<Jf.BaseItemDto | null>} */ (e).detail;
  const body = /** @type {Element} */ (e.target).querySelector('.homehero .hero__body');
  if (shown) unmount(shown);
  shown = item && body ? mount(HeroFacts, { target: body, props: { item } }) : null;
}

export function initHeroFacts(root = document) {
  root.addEventListener(HERO_ITEM, show);
}
