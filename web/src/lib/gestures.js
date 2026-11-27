/* Web variant of phone/src/lib/gestures.js (swapped in by web/vite.config.js;
 * this file imports the original under its real path, which the redirect
 * leaves alone for it). Everything is the phone's, except `longpress` — the
 * hook for every node that can have a context menu (Tile, EpisodeRow, the
 * season pills). A desktop has no press-and-hold: holding the mouse button
 * opens nothing, and a click of any length stays a click. Instead:
 *   - a right-click opens the menu (the desktop's "more actions"), and so do
 *     Shift+F10 and the Menu key, which raise the same contextmenu event on
 *     the focused element; the browser's own menu never shows on the node;
 *   - the node gets a visible ⋯ button that opens it (ctxmore.js), and a tile
 *     its link/button role and description;
 *   - each open tells ctxmenu.js where it came from (pointer, key or ⋯), so
 *     the menu is placed there, takes focus and gives it back.
 * The desktop menu has no lifted preview: the phone's pressSource() never
 * knows a detail's rect here, so ContextMenu does not hide the node for one. */
import { noteOpen, viaKeyboard } from './ctxmenu.js';
import { moreFor } from './ctxmore.js';

export * from '../../../phone/src/lib/gestures.js';

/* The desktop has no rubber band to stretch Home's hero into: a page scroller
 * never goes above 0 under a mouse or a trackpad. The phone's action reads
 * offsetHeight at mount (a forced layout on every Home mount) and keeps a
 * scroll listener and a ResizeObserver for nothing, so the web's is a no-op
 * (a local export wins over the `export *` above). */
export function pullStretch() {}

/** @param {VR.LongPressOptions | ((d: VR.LongPressDetail) => void) | null | undefined} n @returns {VR.LongPressOptions} */
const norm = (n) => (typeof n === 'function' ? { onlongpress: n } : { ...(n || {}) });

/** the focused element, if it is inside node (a row's ⋯, a tile's "+") @param {HTMLElement} node */
const focusIn = (node) => {
  const a = document.activeElement;
  return a instanceof HTMLElement && node.contains(a) ? a : null;
};

/** @param {HTMLElement} node @param {VR.LongPressOptions | ((d: VR.LongPressDetail) => void) | null} [opts] */
export function longpress(node, opts) {
  /** @type {VR.LongPressOptions} */
  let o = norm(opts);

  /** @param {VR.LongPressDetail} detail */
  const fire = (detail) => {
    node.dispatchEvent(new CustomEvent('longpress', { detail }));
    o.onlongpress?.(detail);
  };

  /** @param {MouseEvent} e */
  const ctx = (e) => {
    e.preventDefault();
    if (o.disabled) return;
    e.stopPropagation();
    noteOpen({ source: node, returnTo: focusIn(node), x: e.clientX, y: e.clientY, via: viaKeyboard() ? 'key' : 'pointer' });
    fire({ x: e.clientX, y: e.clientY, rect: node.getBoundingClientRect(), node });
  };
  node.addEventListener('contextmenu', ctx);

  const more = moreFor(
    node,
    () => !o.disabled && !!o.onlongpress,
    (btn) => {
      const r = btn.getBoundingClientRect();
      noteOpen({ source: node, returnTo: btn.tabIndex >= 0 ? btn : null, anchor: btn, via: 'button' });
      fire({ x: r.left + r.width / 2, y: r.bottom, rect: node.getBoundingClientRect(), node });
    }
  );

  return {
    /** @param {VR.LongPressOptions | ((d: VR.LongPressDetail) => void) | null} n */
    update(n) {
      o = norm(n);
      more.update();
    },
    destroy() {
      node.removeEventListener('contextmenu', ctx);
      more.destroy();
    }
  };
}
