/* The portrait player's rotate hint ("Turn your iPhone for full screen",
 * Player.svelte) retires for good once the open player has been sideways on
 * this iPhone (docs/ios/ARCHITECTURE.md, "Rotate hint"). Mounted in the phone
 * build with a (orientation: portrait) query the test can turn. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';

const KEY = 'reel.playerTurned';
/** @type {any} */
let m;
/** @type {any} */
let comp;
/** @type {HTMLElement} */
let target;
/** the query's state and its listeners @type {{ portrait: boolean, subs: Set<Function> }} */
let mq;

beforeEach(() => localStorage.clear());
afterEach(() => {
  try {
    m.svelte.unmount(comp);
  } catch {}
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const MOVIE = { Id: 'm1', Type: 'Movie', Name: 'The Silent Harbor', ProductionYear: 2021, RunTimeTicks: 100 * 60 * 10000000, UserData: {} };

/** what the session so far left in storage: freshImport() starts from an empty one */
const kept = () => Object.fromEntries(Object.keys(localStorage).filter((k) => k === KEY).map((k) => [k, /** @type {string} */ (localStorage.getItem(k))]));

/** the player mounted on a fresh module graph @param {{ open: boolean, portrait: boolean, storage?: Record<string, string> }} o */
async function mount({ open, portrait, storage = {} }) {
  mq = { portrait, subs: new Set() };
  vi.spyOn(window, 'matchMedia').mockImplementation((/** @type {string} */ q) => /** @type {any} */ (/portrait/.test(q)
    ? { get matches() { return mq.portrait; }, media: q, addEventListener(/** @type {string} */ _t, /** @type {Function} */ f) { mq.subs.add(f); }, removeEventListener(/** @type {string} */ _t, /** @type {Function} */ f) { mq.subs.delete(f); } }
    : { matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  m = await freshImport({
    storage,
    modules: { svelte: 'node_modules/svelte/src/index-client.js', Player: 'phone/src/player/Player.svelte', player: 'src/lib/player.svelte.js' }
  });
  const net = mockFetch();
  for (const p of ['/Sessions/Playing/Stopped', '/Sessions/Playing/Progress']) net.on('POST', p, null);
  Object.assign(m.player.P, { item: MOVIE, detailItem: MOVIE, next: null, source: { Id: 'src-m1', MediaStreams: [] }, sessionId: 'ps-1', loading: false, spinner: false, error: null });
  target = document.createElement('div');
  document.body.append(target);
  comp = m.svelte.mount(m.Player.default, { target, props: { open } });
  m.svelte.flushSync();
}
/** the iPhone is turned @param {boolean} portrait */
function turn(portrait) {
  mq.portrait = portrait;
  for (const f of mq.subs) f({ matches: portrait });
  m.svelte.flushSync();
}
const hint = () => target.querySelector('.rotatehint');

describe('phone player: the rotate hint', () => {
  it('shows upright on an iPhone that was never turned in the player', async () => {
    await mount({ open: true, portrait: true });
    expect(hint()?.textContent).toContain('Turn your iPhone for full screen');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('is gone once the open player was turned, also upright again and on the next start', async () => {
    await mount({ open: true, portrait: true });
    turn(false);
    turn(true);
    expect(target.querySelector('.pport__info')).not.toBeNull();
    expect(hint()).toBeNull();

    const storage = kept();
    m.svelte.unmount(comp);
    document.body.innerHTML = '';
    await mount({ open: true, portrait: true, storage });
    expect(target.querySelector('.pport__info')).not.toBeNull();
    expect(hint()).toBeNull();
  });

  it('a player that opens already sideways retires it too', async () => {
    await mount({ open: true, portrait: false });
    turn(true);
    expect(target.querySelector('.pport__info')).not.toBeNull();
    expect(hint()).toBeNull();
  });

  it('a turn while the player is closed does not count', async () => {
    await mount({ open: false, portrait: true });
    turn(false);
    turn(true);
    expect(localStorage.getItem(KEY)).toBeNull();

    const storage = kept();
    m.svelte.unmount(comp);
    document.body.innerHTML = '';
    await mount({ open: true, portrait: true, storage });
    expect(hint()).not.toBeNull();
  });

  it('without storage it still retires for the session', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    await mount({ open: true, portrait: true });
    expect(hint()).not.toBeNull();
    turn(false);
    turn(true);
    expect(hint()).toBeNull();
  });
});
