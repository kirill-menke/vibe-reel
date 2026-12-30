/* Streaming quality per network on the phone (phone/src/lib/net.svelte.js; the
 * rules both builds share: test/web/net-quality.web.test.js). The phone app had
 * one cap for every network, and it is often started, or brought back, where
 * nobody answers. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mockFetch } from '../helpers/fetch.js';
import { captureListeners } from '../helpers/pwa.js';

const CAP = 'reel.qualityCellular';

/** A start of the app; `answer` as mockFetch takes it. */
async function boot(answer) {
  const net = mockFetch();
  net.reset();
  net.on('GET', '/net.json', answer);
  vi.resetModules();
  const mod = await import('../../phone/src/lib/net.svelte.js');
  const engine = await import('../../src/lib/player.svelte.js');
  await mod.initQuality();
  return { ...mod, engine, net };
}

let live;
beforeEach(() => {
  localStorage.clear();
  live = captureListeners();
});
afterEach(() => live.stop());

describe('phone streaming quality', () => {
  it('the one cap from before holds on both networks until one is changed', async () => {
    localStorage.setItem(CAP, '4000000');
    let p = await boot({ via: 'tunnel' });
    expect(p.engine.getQualityCap()).toBe(4000000);
    p = await boot({ via: 'lan' });
    expect(p.engine.getQualityCap()).toBe(4000000);
    p.pickQuality('original');
    expect((await boot({ via: 'tunnel' })).engine.getQualityCap()).toBe(4000000);
    expect((await boot({ via: 'lan' })).engine.getQualityCap()).toBe('original');
  });

  it('started without a connection: the last cap stays, and the network counts once it is back', async () => {
    expect((await boot({ via: 'tunnel' })).engine.getQualityCap()).toBe(8000000);
    const { engine, NET, net } = await boot(() => Promise.reject(new TypeError('offline')));
    expect(engine.getQualityCap()).toBe(8000000);
    expect(NET.via).toBeNull();
    net.reset();
    net.on('GET', '/net.json', { via: 'lan' });
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(NET.via).toBe('lan'));
    expect(engine.getQualityCap()).toBe('original');
  });

  it('an address that answers with the app instead (the tailnet’s) counts as home', async () => {
    const { engine, NET } = await boot(() => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }));
    expect(NET.via).toBeNull();
    expect(engine.getQualityCap()).toBe('original');
  });
});
