/* The phone player on the lock screen (Media Session, Player.svelte) while Up
 * Next holds ("Still watching?", docs/ios/ARCHITECTURE.md). Over AirPlay with
 * the iPhone locked the TV shows the last frame and the card is on the phone
 * only, so the lock screen's Now Playing says why it stopped and names the next
 * episode, and its Play goes on to that episode once the file has ended. Its
 * position runs at the speed picked in the player, from the moment it is picked.
 *
 * Mounted in the phone build with a fake navigator.mediaSession. Whether the
 * card holds is the engine's (player.phone-branches.test.js drives it through
 * two untouched roll-ons); here its reader upNextHeld() is answered by the test. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';

/** @type {any} */
let m;
/** @type {any} */
let comp;
/** @type {{ metadata: any, playbackState: string, handlers: Record<string, Function | null>, setActionHandler(a: string, f: Function | null): void, setPositionState: import('vitest').Mock }} */
let ms;
afterEach(() => {
  try {
    m.svelte.unmount(comp);
  } catch {}
  document.body.innerHTML = '';
  delete (/** @type {any} */ (navigator).mediaSession);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ep = (/** @type {number} */ n, /** @type {string} */ Name) => ({
  Id: 'e' + n, Type: 'Episode', Name, IndexNumber: n, ParentIndexNumber: 2, SeriesId: 'show1', SeriesName: 'Night Line', SeasonId: 'season2', RunTimeTicks: 45 * 60 * 10000000, UserData: {}
});
const E3 = ep(3, 'Last Train');
const E4 = ep(4, 'Terminus');

/** the player open on E3 with E4 next @param {{ held: boolean, state?: Record<string, any> }} o */
async function play({ held, state = {} }) {
  ms = {
    metadata: null, playbackState: 'none', handlers: {},
    setActionHandler(a, f) { this.handlers[a] = f; },
    setPositionState: vi.fn()
  };
  Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: ms });
  vi.stubGlobal('MediaMetadata', class { constructor(/** @type {any} */ o) { Object.assign(this, o); } });
  vi.spyOn(window, 'matchMedia').mockImplementation((/** @type {string} */ q) => /** @type {any} */ ({
    matches: /portrait/.test(q), media: q, addEventListener() {}, removeEventListener() {}
  }));
  m = await freshImport({
    modules: { svelte: 'node_modules/svelte/src/index-client.js', Player: 'phone/src/player/Player.svelte', player: 'src/lib/player.svelte.js' }
  });
  const net = mockFetch();
  net.on('GET', '/Items/e4', E4);
  net.on('POST', '/Items/e4/PlaybackInfo', net.hang());
  for (const p of ['/Sessions/Playing/Stopped', '/Sessions/Playing/Progress']) net.on('POST', p, null);
  vi.spyOn(m.player, 'upNextHeld').mockReturnValue(held);
  const P = m.player.P;
  Object.assign(P, { item: E3, detailItem: E3, next: E4, source: { Id: 'src-e3', MediaStreams: [] }, sessionId: 'ps-1', loading: false, spinner: false, error: null, ...state });
  const target = document.createElement('div');
  document.body.append(target);
  comp = m.svelte.mount(m.Player.default, { target, props: { open: true } });
  m.svelte.flushSync();
  const video = /** @type {HTMLVideoElement} */ (target.querySelector('video'));
  const resume = vi.spyOn(video, 'play').mockResolvedValue(undefined);
  return { P, net, video, resume };
}
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  m.svelte.flushSync();
};

describe('phone player: the lock screen while Up Next holds', () => {
  it('an episode that plays is named by its code, title and show', async () => {
    await play({ held: false });
    expect(ms.metadata.title).toBe('S2 · E3 · Last Train');
    expect(ms.metadata.artist).toBe('Night Line');
  });

  it('held: it reads Still watching? and names the next episode', async () => {
    await play({ held: true });
    expect(ms.metadata.title).toBe('Still watching?');
    expect(ms.metadata.artist).toBe('Next: E4 · Terminus');
  });

  it('held on a season finale: the lock screen and the portrait Up Next row name the next season', async () => {
    const S3E1 = { ...ep(1, 'New Line'), Id: 's3e1', ParentIndexNumber: 3, SeasonId: 'season3' };
    await play({ held: true, state: { next: S3E1 } });
    expect(ms.metadata.artist).toBe('Next: S3 · E1 · New Line');
    expect(document.querySelector('.vr-pport-next .episode__num')?.textContent).toBe('S3 · E1 · 45m');
    m.svelte.unmount(comp);

    await play({ held: false });
    expect(document.querySelector('.vr-pport-next .episode__num')?.textContent).toBe('E4 · 45m');
  });

  it('held, after Watch credits took the card away: the episode again', async () => {
    await play({ held: true, state: { upNextOff: true } });
    expect(ms.metadata.title).toBe('S2 · E3 · Last Train');
  });

  it('held and the file has ended: Play starts the next episode', async () => {
    const { P, net, video, resume } = await play({ held: true });
    Object.defineProperty(video, 'ended', { configurable: true, value: true });
    /** @type {Function} */ (ms.handlers.play)({ action: 'play' });
    expect(P.loadingItem?.Id).toBe('e4');
    expect(resume).not.toHaveBeenCalled();
    await settle();
    await settle();
    expect(net.calls.filter((/** @type {any} */ c) => c.method === 'POST' && c.path === '/Items/e4/PlaybackInfo')).toHaveLength(1);
  });

  it('held with the credits still running, and an ended file that is not held: Play resumes the video', async () => {
    const a = await play({ held: true });
    /** @type {Function} */ (ms.handlers.play)({ action: 'play' });
    expect(a.resume).toHaveBeenCalledTimes(1);
    expect(a.P.loadingItem).toBeFalsy();
    m.svelte.unmount(comp);

    const b = await play({ held: false });
    Object.defineProperty(b.video, 'ended', { configurable: true, value: true });
    /** @type {Function} */ (ms.handlers.play)({ action: 'play' });
    expect(b.resume).toHaveBeenCalledTimes(1);
    expect(b.P.loadingItem).toBeFalsy();
  });
});

describe('phone player: the lock screen at the playback speed', () => {
  it('a speed picked in the player goes to the lock screen at once, and the video plays at it', async () => {
    // the sheet's WAAPI transitions end at once (happy-dom never ends one), as in player.episodes.test.js
    const animate = Element.prototype.animate;
    vi.spyOn(Element.prototype, 'animate').mockImplementation(function (/** @type {any[]} */ ...a) {
      const an = animate.apply(/** @type {any} */ (this), /** @type {any} */ (a));
      queueMicrotask(() => an.finish());
      return an;
    });
    const { video } = await play({ held: false, state: { pos: 600, dur: 2700, paused: false } });
    // the engine reads the clock from the element as the controls come up
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 600, set() {} });
    Object.defineProperty(video, 'duration', { configurable: true, get: () => 2700 });
    expect(ms.setPositionState).toHaveBeenLastCalledWith({ duration: 2700, position: 600, playbackRate: 1 });

    /** @type {HTMLButtonElement} */ (document.querySelector('.pport__tools button[aria-label="Playback speed: Normal"]')).click();
    m.svelte.flushSync();
    await settle();
    const rows = [.../** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('[role="radiogroup"][aria-label="Playback speed"] [role="radio"]'))];
    expect(rows.map((r) => (r.getAttribute('aria-checked') === 'true' ? '✓ ' : '') + r.textContent?.trim())).toEqual(['0.5×', '0.75×', '✓ Normal', '1.25×', '1.5×']);
    const n = ms.setPositionState.mock.calls.length;
    /** @type {HTMLButtonElement} */ (rows.find((r) => r.textContent?.trim() === '1.5×')).click();
    m.svelte.flushSync();

    // well inside the 1.5 s between two position updates: the new rate does not wait for the next one
    expect(ms.setPositionState).toHaveBeenCalledTimes(n + 1);
    expect(ms.setPositionState).toHaveBeenLastCalledWith({ duration: 2700, position: 600, playbackRate: 1.5 });
    expect([video.playbackRate, video.defaultPlaybackRate]).toEqual([1.5, 1.5]);
    expect(document.querySelector('.pport__tools .pspeed')?.textContent).toBe('1.5×');
  });
});
