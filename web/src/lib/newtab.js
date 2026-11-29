/* A page in a new tab, by the gestures a link has in any web site: Ctrl+click
 * (⌘+click on a Mac), a middle click, and Ctrl/⌘+Enter on the focused element.
 * The current page, its scroll position and its focus stay as they are.
 *
 * The elements that open a page are not anchors (a tile is a div that holds
 * the quick-add button; the shared markup has no hrefs), so the browser does
 * none of this by itself. Instead of teaching every caller a destination, the
 * gesture arms an intent and the element's own click runs: whatever it pushes
 * onto the router next goes to window.open() with that route's URL instead
 * (router.setDivert). A tile that looks its title up first (Trending, a search
 * result) is covered the same way, as long as the answer comes within HOLD_MS
 * — about how long a browser lets a click open a tab.
 *
 * Matched: tiles that are links (ctxmore.js gives a page-opening tile
 * role=link; Continue Watching tiles play and are left alone), cast members,
 * Search's chart cards, an episode's show link and the Details button of
 * Home's hero. Not when the gesture is on a control inside one (the quick-add
 * "+", the ⋯). Shift and Alt are left to the browser. The intent ends with the
 * next press or key, and with Back or Forward.
 *
 * The intent itself lives in tabintent.js, with the "Open in new tab" item
 * of a tile's menu, which arms it the same way. */
import { R, setDivert } from '$p/lib/router.svelte.js';
import { urlOf } from './urlsync.svelte.js';
import { isMac } from './shellkeys.js';
import { HOLD_MS, arm, disarm, take } from './tabintent.js';

const OPENS = '.tile[role="link"], .cast, .catcard, .detail__series, .homehero .hero__actions > .btn--glass';
export { HOLD_MS };

/** @param {Event} e @returns {HTMLElement | null} the page-opening element the event is on */
function opener(e) {
  const t = e.target instanceof Element ? e.target : null;
  const el = /** @type {HTMLElement | null} */ (t?.closest(OPENS) || null);
  if (!t || !el) return null;
  const inner = t.closest('button, a, input');
  return inner && inner !== el && el.contains(inner) ? null : el;
}

/** @param {MouseEvent | KeyboardEvent} e  the platform's new-tab modifier, and no other */
function mod(e) {
  if (e.shiftKey || e.altKey) return false;
  return isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** @param {HTMLElement} el */
function openFrom(el) {
  arm();
  el.click();
}

/** @param {MouseEvent} e */
function onClick(e) {
  if (e.button === 0 && mod(e) && opener(e)) arm();
}

/** @param {MouseEvent} e */
function onAuxClick(e) {
  const el = e.button === 1 ? opener(e) : null;
  if (!el) return;
  e.preventDefault();
  openFrom(el);
}

/** no autoscroll cursor from a middle press on something that opens @param {MouseEvent} e */
function onMouseDown(e) {
  if (e.button === 1 && opener(e)) e.preventDefault();
}

/** @param {KeyboardEvent} e */
function onKey(e) {
  // a held modifier repeats while a lookup is still on its way
  if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift' || e.key === 'Alt') return;
  const el = e.key === 'Enter' && mod(e) ? opener(e) : null;
  if (!el || el !== e.target) return disarm();
  // ours alone: the element's own Enter would open the page here as well
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat) openFrom(el);
}

/** @param {VR.RouteName} name @param {VR.RouteParams} params */
function divert(name, params) {
  if (!take()) return false;
  window.open(urlOf(R.tab, { name, params }), '_blank', 'noopener');
  return true;
}

let started = false;
export function initNewTab() {
  if (started) return;
  started = true;
  setDivert(divert);
  document.addEventListener('pointerdown', disarm, true);
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onAuxClick, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('popstate', disarm, true);
}
