/* What the demo needs of an iPhone when it runs in a desktop browser, inside
 * the phone frame on kirill.es (`?frame` in the URL):
 *
 *   - the screen's furniture: a 9:41 status bar, the Dynamic Island and the
 *     home indicator, over the app as on the device, with the safe-area
 *     insets (59 / 34 px) the app pads for;
 *   - a mouse that acts as a finger: a fingertip for a cursor (pressed while
 *     the button is down); a left-button drag scrolls what a finger would
 *     scroll, and coasts on release; it also dispatches touchstart / touchmove
 *     / touchend, for the app's own gestures (the edge-swipe back, the sheets'
 *     drag, the hero carousel); a right-click is a long-press.
 *
 * Which drag scrolls follows the page as a finger would: the nearest
 * scrollable ancestor along the drag's axis, unless `touch-action` keeps that
 * axis for the app (the player, the sheet handles, the carousel's sideways
 * swipe) or the app's touchmove handler called preventDefault. Snapping rails
 * land on a snap point. A drag that moved swallows the click after it.
 *
 * The touch part is phone/dev/client.js's (dev-server only, never built),
 * trimmed to what a visitor needs. It switches itself off on the first real
 * touch; where the browser has no TouchEvent (Firefox and Safari on the
 * desktop) taps still work as clicks and drags still scroll. Opened on a
 * phone, without `?frame`, none of this runs: the device has its own. */

const SAFE = { top: 59, right: 0, bottom: 34, left: 0 };

function furniture() {
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(SAFE)) r.setProperty('--safe-' + k, v + 'px');
  const css = document.createElement('style');
  css.textContent = `
    .demo-sb{position:fixed;top:0;left:0;right:0;height:54px;display:flex;align-items:center;justify-content:space-between;
      padding:4px 30px 0 46px;box-sizing:border-box;font:600 17px/1 -apple-system,"SF Pro Text",Inter,system-ui,sans-serif;
      letter-spacing:-.01em;color:#fff;z-index:2147483646;pointer-events:none}
    .demo-sb svg{height:12px;fill:#fff}
    .demo-island{position:fixed;top:11px;left:50%;width:124px;height:36px;margin-left:-62px;border-radius:18px;background:#000;
      z-index:2147483647;pointer-events:none}
    .demo-home{position:fixed;bottom:8px;left:50%;width:136px;height:5px;margin-left:-68px;border-radius:3px;background:#fff;
      opacity:.75;z-index:2147483647;pointer-events:none}
    html.demo-nosel, html.demo-nosel *{-webkit-user-select:none!important;user-select:none!important}`;
  document.head.appendChild(css);
  const sb = document.createElement('div');
  sb.className = 'demo-sb';
  sb.innerHTML =
    '<span>9:41</span><span style="display:flex;align-items:center;gap:6px">' +
    '<svg viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>' +
    '<svg viewBox="0 0 16 12"><path d="M8 2.3c2.2 0 4.2.8 5.7 2.2l1.1-1.1A9.7 9.7 0 0 0 8 .7 9.7 9.7 0 0 0 1.2 3.4l1.1 1.1A8.1 8.1 0 0 1 8 2.3zm0 3.2c1.3 0 2.5.5 3.4 1.3l1.1-1.1A6.4 6.4 0 0 0 8 3.9a6.4 6.4 0 0 0-4.5 1.8l1.1 1.1c.9-.8 2.1-1.3 3.4-1.3zm0 3.2c-.5 0-.9.2-1.2.5L8 10.4l1.2-1.2c-.3-.3-.7-.5-1.2-.5z"/></svg>' +
    '<svg viewBox="0 0 27 12"><rect x=".5" y=".5" width="23" height="11" rx="3.3" fill="none" stroke="#fff" stroke-opacity=".45"/><rect x="2" y="2" width="17" height="8" rx="2"/><path d="M25 4v4c.8-.3 1.5-1.1 1.5-2S25.8 4.3 25 4z" fill-opacity=".45"/></svg></span>';
  const island = document.createElement('div');
  island.className = 'demo-island';
  const home = document.createElement('div');
  home.className = 'demo-home';
  document.body.append(sb, island, home);
}

/* The cursor: an ensō — an open brush circle in VibeReel's gold, with a dark
 * halo so it reads on the light screens too — around the point a fingertip
 * touches. Pressed, it shrinks and fills. */
const ENSO = 'M21 7.3C26.5 10 27.4 17.5 24 22.2 20.6 27 13 27.6 8.6 23.4 4.4 19.4 4.8 11.6 9.6 8c1.8-1.4 3.4-1.9 5-2c.8-.1 1.5 0 2.1.3';
const ring = (scale, fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">` +
  `<g transform="translate(16 16) scale(${scale}) translate(-16 -16)">` +
  `<circle cx="16" cy="16" r="8.4" fill="rgba(230,180,80,${fill})"/>` +
  `<path d="${ENSO}" fill="none" stroke="#0a0a0c" stroke-opacity=".5" stroke-width="4.2" stroke-linecap="round"/>` +
  `<path d="${ENSO}" fill="none" stroke="#e6b450" stroke-width="2.3" stroke-linecap="round"/>` +
  `</g><circle cx="16" cy="16" r="2.1" fill="#e6b450" stroke="#0a0a0c" stroke-opacity=".5"/>` +
  `</svg>`;
const cursor = (scale, fill) => `url("data:image/svg+xml,${encodeURIComponent(ring(scale, fill))}") 16 16, pointer`;

function fingertip() {
  const css = document.createElement('style');
  css.textContent =
    `html, html * { cursor: ${cursor(1, 0.12)} !important; }` +
    `html.demo-press, html.demo-press * { cursor: ${cursor(0.74, 0.45)} !important; }`;
  document.head.appendChild(css);
  const root = document.documentElement.classList;
  addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && e.button === 0 && root.add('demo-press'), true);
  for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => root.remove('demo-press'), true);
}

/* May a finger's drag along `axis` scroll here, as `touch-action` says up the tree? */
function pans(from, axis) {
  for (let el = from; el; el = el.parentElement) {
    const ta = getComputedStyle(el).touchAction;
    if (!ta || ta === 'auto' || ta.includes('manipulation')) continue;
    if (ta === 'none') return false;
    if (!(axis === 'x' ? /pan-(x|left|right)/ : /pan-(y|up|down)/).test(ta)) return false;
  }
  return true;
}

/* The nearest ancestor that scrolls along `axis` and has room to. */
function scrollerOf(from, axis) {
  for (let el = from; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    const ov = axis === 'x' ? cs.overflowX : cs.overflowY;
    if ((ov === 'auto' || ov === 'scroll') && (axis === 'x' ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight) > 1) return el;
  }
  return null;
}

function mouseAsFinger() {
  const touchable = typeof Touch === 'function' && typeof TouchEvent === 'function';
  let on = !(navigator.maxTouchPoints > 0);
  addEventListener('touchstart', (e) => e.isTrusted && (on = false), { capture: true, passive: true });

  let tid = 100;
  /** @type {any} the gesture under way: where it started, whether it moved, what it scrolls */
  let g = null;
  /** @type {number} */
  let coast = 0;
  const mk = (id, target, x, y) => new Touch({ identifier: id, target, clientX: x, clientY: y, pageX: x + scrollX, pageY: y + scrollY, screenX: x, screenY: y, radiusX: 11, radiusY: 11, force: 1 });
  // → false when a handler called preventDefault: the app took the gesture
  const fire = (type, target, touches, changed) =>
    target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, touches, targetTouches: touches.filter((t) => t.target === target), changedTouches: changed }));
  const editable = (el) => !!el.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  const swallowNextClick = () => {
    const sw = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      removeEventListener('click', sw, true);
    };
    addEventListener('click', sw, true);
    setTimeout(() => removeEventListener('click', sw, true), 400);
  };

  const pos = (el, axis) => (axis === 'x' ? el.scrollLeft : el.scrollTop);
  const setPos = (el, axis, v) => (axis === 'x' ? (el.scrollLeft = v) : (el.scrollTop = v));
  const stopCoast = () => {
    cancelAnimationFrame(coast);
    coast = 0;
  };
  /* scrolling by hand: no snapping or smoothing in the way, put back afterwards */
  const grab = (el) => {
    const saved = { snap: el.style.scrollSnapType, behavior: el.style.scrollBehavior, snaps: getComputedStyle(el).scrollSnapType !== 'none' };
    el.style.scrollSnapType = 'none';
    el.style.scrollBehavior = 'auto';
    return saved;
  };
  const release = (el, axis, saved, v) => {
    el.style.scrollSnapType = saved.snap;
    el.style.scrollBehavior = saved.behavior;
    if (saved.snaps) {
      // a snapping rail: where the flick would carry it, and the browser snaps from there
      el.scrollTo({ [axis === 'x' ? 'left' : 'top']: pos(el, axis) + v * 220, behavior: 'smooth' });
      return;
    }
    let last = performance.now();
    const step = (t) => {
      const dt = Math.min(t - last, 40);
      last = t;
      const before = pos(el, axis);
      setPos(el, axis, before + v * dt);
      v *= Math.pow(0.95, dt / 16);
      coast = Math.abs(v) > 0.02 && pos(el, axis) !== before ? requestAnimationFrame(step) : 0;
    };
    coast = requestAnimationFrame(step);
  };

  // bubble phase: runs after the element's own pointerdown handlers, as on iOS
  addEventListener('pointerdown', (e) => {
    if (!on || e.pointerType !== 'mouse' || e.button !== 0 || !(e.target instanceof Element)) return;
    stopCoast();
    g = { id: ++tid, target: e.target, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false, claimed: false, decided: false, el: null, axis: null, saved: null, samples: [] };
    if (!editable(e.target)) document.documentElement.classList.add('demo-nosel');
    if (touchable) {
      const t = mk(g.id, g.target, e.clientX, e.clientY);
      fire('touchstart', g.target, [t], [t]);
    }
  });
  addEventListener('pointermove', (e) => {
    if (!g || e.pointerType !== 'mouse') return;
    if (!(e.buttons & 1)) return end(e, 'touchend');
    if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 10) g.moved = true;
    if (touchable) {
      const t = mk(g.id, g.target, e.clientX, e.clientY);
      if (!fire('touchmove', g.target, [t], [t])) g.claimed = true;
    }
    if (!g.decided && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 6) {
      g.decided = true;
      g.axis = Math.abs(e.clientX - g.x0) > Math.abs(e.clientY - g.y0) ? 'x' : 'y';
      const el = !g.claimed && !editable(g.target) && !g.target.closest('[role="slider"], input[type="range"]') && pans(g.target, g.axis) ? scrollerOf(g.target, g.axis) : null;
      if (el) {
        g.el = el;
        g.saved = grab(el);
      }
    }
    if (g.el && !g.claimed) {
      const d = g.axis === 'x' ? g.x - e.clientX : g.y - e.clientY;
      setPos(g.el, g.axis, pos(g.el, g.axis) + d);
      const now = performance.now();
      g.samples.push([now, d]);
      while (g.samples.length && now - g.samples[0][0] > 90) g.samples.shift();
    }
    g.x = e.clientX;
    g.y = e.clientY;
  }, true);
  const end = (e, type) => {
    const s = g;
    g = null;
    document.documentElement.classList.remove('demo-nosel');
    if (touchable) fire(type, s.target, [], [mk(s.id, s.target, e.clientX, e.clientY)]);
    if (s.moved && type === 'touchend') swallowNextClick();
    if (s.el) {
      const span = s.samples.length > 1 ? performance.now() - s.samples[0][0] : 0;
      // a pause before letting go is no flick
      const fresh = s.samples.length && performance.now() - s.samples[s.samples.length - 1][0] < 60;
      const v = span > 0 && fresh && type === 'touchend' && !s.claimed ? s.samples.reduce((n, [, d]) => n + d, 0) / span : 0;
      release(s.el, s.axis, s.saved, Math.max(-6, Math.min(6, v)));
    }
  };
  addEventListener('pointerup', (e) => g && e.pointerType === 'mouse' && end(e, 'touchend'), true);
  addEventListener('pointercancel', (e) => g && e.pointerType === 'mouse' && end(e, 'touchcancel'), true);
  // an <img>/<a> drag would start the browser's drag-and-drop and cancel the pointer
  addEventListener('dragstart', (e) => on && e.preventDefault(), true);
  addEventListener('wheel', stopCoast, { capture: true, passive: true });

  /* right-click = long-press: a synthetic 600 ms touch hold */
  for (const type of ['pointerdown', 'pointerup']) {
    addEventListener(type, (e) => on && e.pointerType === 'mouse' && e.button === 2 && e.stopImmediatePropagation(), true);
  }
  addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!on || !(e.target instanceof Element)) return;
    const init = { bubbles: true, cancelable: true, composed: true, pointerId: 4242, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: e.clientX, clientY: e.clientY, width: 22, height: 22, pressure: 0.5 };
    const target = e.target;
    target.dispatchEvent(new PointerEvent('pointerdown', init));
    setTimeout(() => target.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0, pressure: 0 })), 600);
  }, true);
}

export function initDevice() {
  if (!new URLSearchParams(location.search).has('frame')) return;
  furniture();
  if (!(navigator.maxTouchPoints > 0)) fingertip();
  mouseAsFinger();
}
