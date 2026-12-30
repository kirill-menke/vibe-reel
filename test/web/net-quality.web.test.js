/* Streaming quality per network (phone/src/lib/net.svelte.js). /net.json says
 * whether the browser is at home ({"via":"lan"}; no answer counts as home) or
 * away ({"via":"tunnel"}). Each network keeps its own pick, else its default
 * (Original at home, 8 Mbit/s away), and that value becomes the engine's cap
 * (getQualityCap) at start and when the tab comes back after a minute on
 * another network. A pick made away — in Settings, the player's Quality
 * column or the slow-link "Switch to …" button — must never follow the laptop
 * home, and the reverse. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mockFetch } from '../helpers/fetch.js';
import { captureListeners, visibility } from '../helpers/pwa.js';

const ROOT = '../../phone/src/lib/net.svelte.js';
const ENGINE = '../../src/lib/player.svelte.js';

/** A page load on `via` (null: no /net.json): fresh modules, storage kept. */
async function boot(via, net = mockFetch()) {
  net.reset();
  net.on('GET', '/net.json', via ? { via } : net.status(404));
  vi.resetModules();
  const mod = await import(/* @vite-ignore */ ROOT);
  const engine = await import(/* @vite-ignore */ ENGINE);
  await mod.initQuality();
  return { ...mod, engine, net };
}

let live;
beforeEach(() => {
  localStorage.clear();
  live = captureListeners(); // removed after each test: an old page's listeners never see the next one
});
afterEach(() => {
  live.stop();
  vi.restoreAllMocks();
});

describe('capFor', () => {
  it.each([
    ['lan', null, 'original'],
    [null, null, 'original'],
    ['tunnel', null, 8000000],
    ['tunnel', { lan: 4000000 }, 8000000],
    ['lan', { tunnel: 4000000 }, 'original'],
    ['tunnel', { tunnel: 4000000 }, 4000000],
    ['lan', { lan: 8000000 }, 8000000],
    [null, { lan: 4000000 }, 4000000],
    ['tunnel', { tunnel: 'original' }, 'original'],
    ['tunnel', { tunnel: 123 }, 8000000] // not a cap the engine knows
  ])('via %j with %j → %j', async (via, stored, want) => {
    const { capFor } = await import(/* @vite-ignore */ ROOT);
    expect(capFor(via, stored)).toBe(want);
  });
});

describe('initQuality', () => {
  it('forgets a pick made under the old rule once and applies the network default', async () => {
    localStorage.setItem('reel.web.qualityChosen', '1');
    localStorage.setItem('reel.web.qualityAuto', '8000000');
    localStorage.setItem('reel.qualityCellular', '4000000'); // the old "Switch to 4 Mbit/s", held on every network
    const { engine, NET } = await boot('lan');
    expect(localStorage.getItem('reel.web.qualityChosen')).toBeNull();
    expect(localStorage.getItem('reel.web.qualityAuto')).toBeNull();
    expect(engine.getQualityCap()).toBe('original');
    expect(NET).toEqual({ via: 'lan', cap: 'original' });
  });

  it('a pick away from home stays away; home keeps Original', async () => {
    let p = await boot('tunnel');
    expect(p.engine.getQualityCap()).toBe(8000000);
    p.pickQuality(4000000);
    expect(p.engine.getQualityCap()).toBe(4000000);

    p = await boot('lan');
    expect(p.engine.getQualityCap()).toBe('original');
    expect(p.NET.cap).toBe('original');

    p = await boot('tunnel');
    expect(p.engine.getQualityCap()).toBe(4000000);

    p = await boot(null); // no /net.json: the home slot
    expect(p.engine.getQualityCap()).toBe('original');
    p.pickQuality(8000000);
    p = await boot('lan');
    expect(p.engine.getQualityCap()).toBe(8000000);
    p = await boot('tunnel');
    expect(p.engine.getQualityCap()).toBe(4000000);
  });

  it('a pick made before /net.json answered belongs to the network it names', async () => {
    const net = mockFetch();
    let answer;
    net.on('GET', '/net.json', () => new Promise((r) => (answer = r)));
    vi.resetModules();
    const { initQuality, pickQuality, NET } = await import(/* @vite-ignore */ ROOT);
    const engine = await import(/* @vite-ignore */ ENGINE);
    const started = initQuality();
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    pickQuality(4000000);
    answer({ via: 'tunnel' });
    await started;
    expect(engine.getQualityCap()).toBe(4000000); // not overwritten by the tunnel default
    expect(NET).toEqual({ via: 'tunnel', cap: 4000000 });
    expect((await boot('lan', net)).engine.getQualityCap()).toBe('original');
  });

  it('a pick in the player’s Quality column is remembered once its handler wrote the cap', async () => {
    const { engine, NET } = await boot('tunnel');
    document.body.innerHTML = '<div class="vr-quality"><button class="option" type="button"><span>4 Mbit/s</span></button></div>';
    // TrackPanel's own handler (pmSetQuality) runs after the capture listener
    document.querySelector('.option').addEventListener('click', () => engine.setQualityCap(4000000));
    document.querySelector('.option span').click();
    await vi.waitFor(() => expect(NET.cap).toBe(4000000));
    document.body.innerHTML = '';
    expect((await boot('lan')).engine.getQualityCap()).toBe('original');
    expect((await boot('tunnel')).engine.getQualityCap()).toBe(4000000);
  });

  it('back after more than a minute on the other network: that network’s cap; a short switch asks nothing', async () => {
    const vis = visibility();
    let now = 1e12;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { engine, NET, net } = await boot('lan');
    expect(engine.getQualityCap()).toBe('original');

    net.reset();
    net.on('GET', '/net.json', { via: 'tunnel' });
    vis.hide();
    now += 30000;
    vis.show();
    expect(net.callsTo('/net.json')).toHaveLength(0);

    vis.hide();
    now += 61000;
    vis.show();
    await vi.waitFor(() => expect(NET.via).toBe('tunnel'));
    expect(engine.getQualityCap()).toBe(8000000);
    expect(NET.cap).toBe(8000000);
  });
});
