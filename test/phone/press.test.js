/* phone/src/lib/press.js: which `.episode` rows show a press.
 *
 * `.episode` is in the controller's SEL, and its SKIP leaves out the rows a
 * tap does nothing on: an EpisodeRow that only informs (a div without a role:
 * the unaired "Airs …" row of a show's page) and a switched-off one
 * (aria-disabled, a queued row). The portrait player's Up Next row is a native
 * <button class="episode"> without a role attribute and must stay pressable.
 *
 * Mounted in the phone build: the real EpisodeRow, and the real Player in
 * portrait with a next episode. A quick tap (pointerdown, pointerup) puts
 * `.pressing` on at once, so no timer is waited for. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';

/** @type {any} */
let m;
/** @type {any[]} */
let comps = [];
afterEach(() => {
  for (const c of comps) {
    try {
      m.svelte.unmount(c);
    } catch {}
  }
  comps = [];
  document.body.innerHTML = '';
});

async function load() {
  // the transitions' WAAPI calls end at once (happy-dom never ends one)
  const animate = Element.prototype.animate;
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (/** @type {any[]} */ ...a) {
    const an = animate.apply(/** @type {any} */ (this), /** @type {any} */ (a));
    queueMicrotask(() => an.finish());
    return an;
  });
  vi.spyOn(window, 'matchMedia').mockImplementation((/** @type {string} */ q) => /** @type {any} */ ({
    matches: /portrait/.test(q), media: q, addEventListener() {}, removeEventListener() {}
  }));
  m = await freshImport({
    modules: {
      svelte: 'node_modules/svelte/src/index-client.js',
      Row: 'phone/src/components/detail/EpisodeRow.svelte',
      Player: 'phone/src/player/Player.svelte',
      player: 'src/lib/player.svelte.js',
      press: 'phone/src/lib/press.js'
    }
  });
  mockFetch();
  m.press.initPress();
}

/** @param {any} Comp @param {Record<string, any>} props */
function mount(Comp, props) {
  const target = document.createElement('div');
  document.body.append(target);
  comps.push(m.svelte.mount(Comp, { target, props }));
  m.svelte.flushSync();
  return target;
}

/** a quick tap on `el`: is it shown as pressed? */
function tapped(/** @type {Element} */ el) {
  const ev = (/** @type {string} */ type) => Object.assign(new Event(type, { bubbles: true }), { isPrimary: true, pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
  el.dispatchEvent(ev('pointerdown'));
  el.dispatchEvent(ev('pointerup'));
  return el.classList.contains('pressing');
}

describe('phone press feedback on episode rows', () => {
  it('a row that plays shows the press; the unaired row (no handler, no role) and a queued row (aria-disabled) do not', async () => {
    await load();
    const plays = /** @type {Element} */ (mount(m.Row.default, { title: 'Cold Open', onclick: () => {} }).querySelector('.episode'));
    const unaired = /** @type {Element} */ (mount(m.Row.default, { title: 'Episode 15', status: 'Airs 3 Dec 2026', dl: { status: 'queued', p: 0 } }).querySelector('.episode'));
    const queued = /** @type {Element} */ (mount(m.Row.default, { title: 'Episode 7', dl: { status: 'queued', p: 0 }, onlongpress: () => {} }).querySelector('.episode'));
    expect([unaired.getAttribute('role'), unaired.hasAttribute('aria-disabled')]).toEqual([null, false]);
    expect([queued.getAttribute('role'), queued.getAttribute('aria-disabled')]).toEqual(['button', 'true']);
    expect(tapped(plays)).toBe(true);
    expect(tapped(unaired)).toBe(false);
    expect(tapped(queued)).toBe(false);
  });

  it('the portrait player’s Up Next row, a native button, shows the press', async () => {
    await load();
    const TICKS = 10000000;
    const ep = (/** @type {number} */ n) => ({ Id: 'e' + n, Type: 'Episode', Name: 'Episode ' + n, IndexNumber: n, ParentIndexNumber: 2, SeriesId: 'show1', SeriesName: 'Night Line', SeasonId: 'season2', RunTimeTicks: 40 * 60 * TICKS, UserData: {} });
    Object.assign(m.player.P, { item: ep(1), detailItem: ep(1), next: ep(2), source: { Id: 'src-e1', MediaStreams: [] }, sessionId: 'ps-1', loading: false, spinner: false, error: null, osdShown: true });
    const row = /** @type {Element} */ (mount(m.Player.default, { open: true }).querySelector('.vr-pport-next .episode'));
    expect(row?.tagName).toBe('BUTTON');
    expect(row.hasAttribute('role')).toBe(false);
    expect(tapped(row)).toBe(true);
  });
});
