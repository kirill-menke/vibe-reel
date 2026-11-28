/* Play on the poster under the pointer: the Movies and Shows grids
 * (phone/src/screens/Library.svelte, its `__WEB__` branch). A click on a tile
 * opens the title's page; the round gold button at the art's bottom-left
 * starts the title in the player instead, and closing the player leaves the
 * grid where it was.
 *
 * DOM work, like the ⋯ (ctxmore.js): the shared Tile markup can't grow an
 * element without moving the phone bundle. The button is made the first time
 * the pointer or focus enters a tile, so a grid of a thousand titles carries
 * none until one is asked for, and its name is set again on every entry
 * ("Resume X" once a movie has a position). tabindex -1, as the ⋯: a grid
 * keeps one Tab stop per tile, and the keyboard has the same action as the
 * first item of the tile's menu (Shift+F10). tiletips.js turns the aria-label
 * into the tooltip. Look: styles/browse.css. */

const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 5.3v13.4a1 1 0 0 0 1.5.86l10.9-6.7a1 1 0 0 0 0-1.72L9 4.44a1 1 0 0 0-1.5.86z"></path></svg>';

/** `labelAt(i)`: the button's name for the i-th tile of the grid, '' for a
 * tile without one (a title still downloading, a show with nothing left to
 * watch); `playAt(i)`: start it.
 * @param {HTMLElement} root the grid's scroller @param {(i: number) => string} labelAt @param {(i: number) => void} playAt
 * @returns {() => void} stop */
export function tilePlay(root, labelAt, playAt) {
  /** @param {Element} tile */
  const indexOf = (tile) => Array.prototype.indexOf.call(tile.parentElement?.children || [], tile);

  /** @param {Event} e */
  function sync(e) {
    const tile = e.target instanceof Element ? e.target.closest('.lib__grid > .tile') : null;
    if (!tile || tile.contains(/** @type {Node | null} */ (/** @type {FocusEvent} */ (e).relatedTarget))) return;
    const frame = tile.querySelector('.tile__frame');
    if (!frame) return;
    let btn = frame.querySelector(':scope > .tileplay');
    const label = labelAt(indexOf(tile));
    if (!label) {
      btn?.remove();
      return;
    }
    if (!btn) {
      const b = (btn = document.createElement('button'));
      b.type = 'button';
      b.className = 'tileplay';
      b.tabIndex = -1;
      b.innerHTML = ICON;
      // not a press or a click on the tile under it: the page stays closed
      b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        // focus to the tile: the player gives it back there on closing, and the
        // grid's arrow keys go on from it (the button is no Tab stop)
        /** @type {HTMLElement} */ (tile).focus({ preventScroll: true });
        playAt(indexOf(tile));
      });
      frame.append(b);
    }
    btn.setAttribute('aria-label', label);
  }

  root.addEventListener('pointerover', sync, { passive: true });
  root.addEventListener('focusin', sync);
  return () => {
    root.removeEventListener('pointerover', sync);
    root.removeEventListener('focusin', sync);
  };
}
