/* The scrubber's right-hand label (phone/src/player/Scrubber.svelte): a tap
 * swaps the time left for the time of day the title ends at the playing speed,
 * the choice is remembered in localStorage 'reel.endTime', a trailer always
 * shows the time left, and while paused the end time slides on as the clock
 * turns. Mounted in the phone build on a fresh module graph, with a fake clock. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';

const KEY = 'reel.endTime';
/** @type {any} */
let m;
/** @type {any} */
let comp;
/** @type {HTMLElement} */
let target;

afterEach(() => {
  try {
    m.svelte.unmount(comp);
  } catch {}
  document.body.innerHTML = '';
  vi.useRealTimers();
  localStorage.clear();
});

/** 22:00:00 on a fixed day, a 60 min title paused at 10:00 @param {{ storage?: Record<string, string>, rate?: number, state?: object, blocked?: boolean }} [o] */
async function mount({ storage = {}, rate = 1, state = {}, blocked = false } = {}) {
  vi.useFakeTimers({ now: new Date(2026, 10, 30, 22, 0, 0), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  m = await freshImport({
    storage,
    modules: { svelte: 'node_modules/svelte/src/index-client.js', Scrubber: 'phone/src/player/Scrubber.svelte', player: 'src/lib/player.svelte.js' }
  });
  Object.assign(m.player.P, { dur: 3600, pos: 600, scrub: null, paused: true, spinner: false, trailer: false, ...state });
  if (blocked) {
    for (const f of /** @type {const} */ (['getItem', 'setItem'])) {
      vi.spyOn(Storage.prototype, f).mockImplementation(() => {
        throw new Error('blocked');
      });
    }
  }
  target = document.createElement('div');
  document.body.append(target);
  comp = m.svelte.mount(m.Scrubber.default, { target, props: { rate } });
  m.svelte.flushSync();
}
const end = () => /** @type {HTMLButtonElement} */ (target.querySelector('button.scrubber__time--end'));
function tap() {
  end().click();
  m.svelte.flushSync();
}
/** @param {number} ms */
function wait(ms) {
  vi.advanceTimersByTime(ms);
  m.svelte.flushSync();
}

describe('phone scrubber: the time it ends', () => {
  it('a tap swaps the time left for the time it ends and back, and the choice is kept', async () => {
    await mount();
    expect([end().textContent, end().getAttribute('aria-label')]).toEqual(['−50:00', '50:00 left. Show when it ends']);
    tap();
    expect([end().textContent, end().getAttribute('aria-label')]).toEqual(['ends 22:50', 'Ends at 22:50. Show time left']);
    expect(localStorage.getItem(KEY)).toBe('1');
    tap();
    expect(end().textContent).toBe('−50:00');
    expect(localStorage.getItem(KEY)).toBe('0');
  });

  it('opens on the end time when it was left there, at the playing speed', async () => {
    await mount({ storage: { [KEY]: '1' }, rate: 1.5 });
    // 50 min left at 1.5× is 33 min 20 s
    expect(end().textContent).toBe('ends 22:33');
  });

  it('slides on while paused, each time its minute turns', async () => {
    await mount({ storage: { [KEY]: '1' }, rate: 1.5 });
    wait(39000);
    expect(end().textContent).toBe('ends 22:33');
    wait(1100); // 22:00:40 + 33:20 = 22:34:00
    expect(end().textContent).toBe('ends 22:34');
    wait(60000);
    expect(end().textContent).toBe('ends 22:35');
  });

  it('follows the position while it plays', async () => {
    await mount({ storage: { [KEY]: '1' }, state: { paused: false } });
    expect(end().textContent).toBe('ends 22:50');
    vi.setSystemTime(new Date(2026, 10, 30, 22, 5, 0));
    m.player.P.pos = 600 + 240; // 4 of the 5 minutes played: a minute was lost to a stall
    m.svelte.flushSync();
    expect(end().textContent).toBe('ends 22:51');
  });

  it('a trailer shows the time left, whatever was chosen', async () => {
    await mount({ storage: { [KEY]: '1' }, state: { trailer: true, dur: 90, pos: 30 } });
    expect(end().textContent).toBe('−1:00');
  });

  it('unreadable storage starts on the time left and a tap still swaps', async () => {
    await mount({ blocked: true });
    expect(end().textContent).toBe('−50:00');
    tap();
    expect(end().textContent).toBe('ends 22:50');
  });
});
