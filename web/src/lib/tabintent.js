/* The intent "the next page goes to a new tab" (newtab.js arms it from a
 * link's gestures and spends it in the router's divert), and the menu item
 * that does the same for a tile whose right-click menu replaced the
 * browser's: "Open in new tab".
 *
 * Imports nothing: the shared screens build that item inside `__WEB__`
 * branches (Library, Home, pendmenu.js), and the phone build drops this
 * module whole. */

/* about how long a browser lets a click open a tab */
export const HOLD_MS = 5000;

let until = 0;

export function arm() {
  until = Date.now() + HOLD_MS;
}

export function disarm() {
  until = 0;
}

/** @returns {boolean} true once per armed intent, while it holds */
export function take() {
  if (Date.now() >= until) return false;
  until = 0;
  return true;
}

/** The menu item under the one that opens the page here. `open` pushes the
 * page at once; nothing stays armed after it.
 * @param {() => unknown} open @returns {VR.CtxItem} */
export function newTabItem(open) {
  return {
    label: 'Open in new tab',
    action: () => {
      arm();
      try {
        open();
      } finally {
        disarm();
      }
    }
  };
}
