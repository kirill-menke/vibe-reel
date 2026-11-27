/* web/src/player/lazy.svelte.js: the player's interface is a chunk the shell
 * asks for at boot and mounts when it arrives. Until then the engine holds a
 * stand-in <video>. A start that got ahead of the chunk is started again once
 * the player is there; when the chunk cannot be had, the user is back on the
 * page with a toast, and the next start asks again. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('$lib/player.svelte.js', () => ({ exitPlayer: vi.fn(), retryPlayback: vi.fn(), setVideoEl: vi.fn() }));
vi.mock('$lib/toast.svelte.js', () => ({ toast: vi.fn() }));
vi.mock('$lib/nav.svelte.js', () => ({ S: { screen: 'home' } }));

/** @type {typeof import('../../web/src/player/lazy.svelte.js')} */
let lazy;
/** @type {{ exitPlayer: import('vitest').Mock, retryPlayback: import('vitest').Mock, setVideoEl: import('vitest').Mock }} */
let engine;
/** the stand-in the module handed to the engine @type {HTMLVideoElement} */
let standIn;
/** @type {{ toast: import('vitest').Mock }} */
let toasts;
/** @type {{ S: { screen: string } }} */
let nav;
const Comp = /** @type {any} */ (() => {});
const arrives = () => Promise.resolve({ default: Comp });
const lost = () => Promise.reject(new Error('Failed to fetch dynamically imported module'));

beforeEach(async () => {
  vi.resetModules();
  engine = /** @type {any} */ (await import('$lib/player.svelte.js'));
  engine.setVideoEl.mockReset();
  lazy = await import('../../web/src/player/lazy.svelte.js');
  standIn = engine.setVideoEl.mock.calls[0][0];
  toasts = /** @type {any} */ (await import('$lib/toast.svelte.js'));
  nav = /** @type {any} */ (await import('$lib/nav.svelte.js'));
  engine.exitPlayer.mockReset().mockImplementation(() => (nav.S.screen = 'detail'));
  engine.retryPlayback.mockReset();
  toasts.toast.mockReset();
  nav.S.screen = 'home';
});

describe('the stand-in', () => {
  it('gives the engine a silent <video> that is in no document, before anything can start', () => {
    expect(engine.setVideoEl).toHaveBeenCalledTimes(1);
    expect(standIn.tagName).toBe('VIDEO');
    expect(standIn.isConnected).toBe(false);
    expect(standIn.volume).toBe(0);
  });
});

describe('the player chunk', () => {
  it('is asked for once and published when it arrives', async () => {
    const get = vi.fn(arrives);
    expect(lazy.PLAYER.comp).toBe(null);
    const a = lazy.loadPlayer(get);
    const b = lazy.loadPlayer(get);
    await Promise.all([a, b]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(lazy.PLAYER.comp).toBe(Comp);
  });

  it('is asked for again after a failed request', async () => {
    await lazy.loadPlayer(lost);
    expect(lazy.PLAYER.comp).toBe(null);
    await lazy.loadPlayer(arrives);
    expect(lazy.PLAYER.comp).toBe(Comp);
  });
});

describe('a start ahead of the player', () => {
  it('starts again once the player is there, and empties the stand-in first', async () => {
    nav.S.screen = 'player';
    standIn.setAttribute('src', 'blob:early');
    standIn.onpause = () => {};
    engine.retryPlayback.mockImplementation(() => expect(standIn.hasAttribute('src')).toBe(false));
    await lazy.playerWanted(arrives);
    expect(standIn.onpause).toBe(null);
    expect(lazy.PLAYER.comp).toBe(Comp);
    expect(engine.retryPlayback).toHaveBeenCalledTimes(1);
    expect(engine.exitPlayer).not.toHaveBeenCalled();
    expect(toasts.toast).not.toHaveBeenCalled();
  });

  it('leaves a player the user already closed alone', async () => {
    nav.S.screen = 'player';
    const p = lazy.playerWanted(arrives);
    nav.S.screen = 'detail';
    await p;
    expect(engine.retryPlayback).not.toHaveBeenCalled();
    expect(engine.exitPlayer).not.toHaveBeenCalled();
  });

  it('returns to the page and says so when the player cannot be loaded; the next start asks again', async () => {
    nav.S.screen = 'player';
    await lazy.playerWanted(lost);
    expect(engine.exitPlayer).toHaveBeenCalledTimes(1);
    expect(nav.S.screen).toBe('detail');
    expect(toasts.toast).toHaveBeenCalledWith('Couldn’t open the player. Reload the page.');
    expect(engine.retryPlayback).not.toHaveBeenCalled();

    nav.S.screen = 'player';
    await lazy.playerWanted(arrives);
    expect(engine.retryPlayback).toHaveBeenCalledTimes(1);
  });
});
