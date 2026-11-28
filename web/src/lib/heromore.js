/* The ⋯ of Home's hero. On the web the hero is the first title in progress,
 * else the first next episode, and the Continue Watching rail leaves that
 * title out (styles/home.css), so its tile's menu — Play from beginning,
 * Mark as watched, Remove from Continue Watching; Details already goes to
 * the title — opens from the hero instead:
 *
 *   - a glass ⋯ after Details ("More actions for <title>", a Tab stop), only
 *     while the hero resumes something or plays a next episode (the markup's
 *     `.hero__progress` row; a newly added title has no menu);
 *   - a right-click on the hero's text, Shift+F10 / the Menu key on one of
 *     its buttons.
 *
 * DOM work, as in ctxmore.js: the shared markup can't grow. Home.svelte
 * listens for HERO_MENU on its page and opens the menu; ctxmenu.js places it
 * and gives focus back. Started once from main.js. */
import { noteOpen, viaKeyboard } from './ctxmenu.js';
import { makeButton } from './ctxmore.js';

export const HERO_MENU = 'vr-heromenu';

/** @param {HTMLElement} btn @param {{ returnTo: HTMLElement, x?: number, y?: number, via: 'pointer' | 'key' | 'button' }} o */
function open(btn, o) {
  noteOpen({ source: btn, anchor: btn, ...o });
  const rect = btn.getBoundingClientRect();
  btn.dispatchEvent(new CustomEvent(HERO_MENU, { bubbles: true, detail: { x: o.x ?? rect.left, y: o.y ?? rect.bottom, rect, node: btn } }));
}

/** Every hero text gets or loses its ⋯. @param {ParentNode} root */
export function syncHero(root = document) {
  for (const body of root.querySelectorAll('.homehero .hero__body')) {
    const actions = body.querySelector('.hero__actions');
    let btn = /** @type {HTMLElement | null | undefined} */ (actions?.querySelector(':scope > .ctxmore'));
    if (!actions || !body.querySelector('.hero__progress')) {
      btn?.remove();
      continue;
    }
    if (!btn) {
      const b = (btn = makeButton('hero', true));
      b.addEventListener('click', () => open(b, { returnTo: b, via: 'button' }));
      actions.append(b);
    }
    const name = 'More actions for ' + (body.querySelector('.hero__title')?.textContent || '').replace(/\s+/g, ' ').trim();
    if (btn.getAttribute('aria-label') !== name) btn.setAttribute('aria-label', name);
  }
}

/** @param {MouseEvent} e */
function onContextMenu(e) {
  const body = e.target instanceof Element ? e.target.closest('.homehero .hero__body') : null;
  const btn = /** @type {HTMLElement | null | undefined} */ (body?.querySelector('.hero__actions > .ctxmore'));
  if (!body || !btn) return;
  e.preventDefault();
  const a = document.activeElement;
  open(btn, { returnTo: a instanceof HTMLElement && body.contains(a) ? a : btn, x: e.clientX, y: e.clientY, via: viaKeyboard() ? 'key' : 'pointer' });
}

let started = false;
export function initHeroMore(root = document.body) {
  if (started || typeof MutationObserver === 'undefined') return;
  started = true;
  let queued = false;
  const run = () => {
    queued = false;
    syncHero(root);
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(run);
  }).observe(root, { subtree: true, childList: true });
  root.addEventListener('contextmenu', /** @type {EventListener} */ (onContextMenu));
  run();
}
