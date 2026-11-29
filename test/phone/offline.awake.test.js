/* offline.svelte.js + awake.js — the screen stays on while a copy is fetched.
 *
 * iOS suspends the app when Auto-Lock turns the screen off, and the copy stops
 * (docs/ios/ARCHITECTURE.md, offline copies). So pump() holds a screen wake
 * lock from the start of a copy until the queue ends (done, paused, failed),
 * asks again when the page returns (iOS drops the lock on hide), asks once
 * more on the next tap when iOS refused (a queue resumed without a tap), and
 * lets go after 5 minutes without a stored segment.
 *
 * navigator.wakeLock is a stub: request() hands out sentinels the test can
 * count and release. */
import { describe, it, expect, vi, onTestFinished } from 'vitest';
import { bootOffline, jellyfinHls } from '../helpers/offline.js';
import { visibility } from '../helpers/pwa.js';
import { movie, source } from '../helpers/media.js';

function wakeLock({ refuse = false } = {}) {
  const wl = {
    refuse,
    sentinels: [],
    request: vi.fn(async (type) => {
      if (wl.refuse) throw new DOMException('denied', 'NotAllowedError');
      const s = new EventTarget();
      s.type = type;
      s.released = false;
      s.release = vi.fn(async () => {
        if (s.released) return;
        s.released = true;
        s.dispatchEvent(new Event('release'));
      });
      wl.sentinels.push(s);
      return s;
    }),
    /** sentinels nobody released */
    get held() {
      return wl.sentinels.filter((s) => !s.released).length;
    }
  };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: wl });
  onTestFinished(() => {
    delete navigator.wakeLock;
  });
  return wl;
}

const film = (id) => movie({ Id: id, MediaSources: [source(undefined, { Id: 's' + id })] });

describe('the screen stays on while a copy is being fetched', () => {
  it('one lock from the tap, held across the queue, released when the last copy is done', async () => {
    const wl = wakeLock();
    visibility();
    const h = await bootOffline();
    const a = film('wa');
    const b = film('wb');
    const sa = jellyfinHls(h, a, { segs: 3 });
    const sb = jellyfinHls(h, b, { segs: 2 });
    let heldAtB = -1;
    sb.seg = () => void (heldAtB = wl.held);
    sa.seg = (i) => (i === 2 ? h.net.hang() : undefined);
    h.off.queueDownload(a, 'original');
    // asked in the tap's own call stack: iOS wants the user's action for it
    expect(wl.request).toHaveBeenCalledTimes(1);
    expect(wl.request).toHaveBeenCalledWith('screen');
    h.off.queueDownload(b, 'original');
    await h.settle();
    expect(wl.held).toBe(1);
    // the first copy ends (paused), the second starts: the same lock goes on
    h.off.pauseDownload('wa');
    await h.settle();
    expect(h.entry('wb').state).toBe('done');
    expect(heldAtB).toBe(1);
    expect(wl.request).toHaveBeenCalledTimes(1);
    expect(wl.held).toBe(0);
    expect(wl.sentinels[0].release).toHaveBeenCalledTimes(1);
  });

  it('pausing the only copy releases the lock', async () => {
    const wl = wakeLock();
    visibility();
    const h = await bootOffline();
    const m = film('wp');
    const srv = jellyfinHls(h, m, { segs: 4 });
    srv.seg = (i) => (i === 1 ? h.net.hang() : undefined);
    h.off.queueDownload(m, 'original');
    await h.settle();
    expect(wl.held).toBe(1);
    h.off.pauseDownload('wp');
    await h.settle();
    expect(wl.held).toBe(0);
    // …and a resume takes it again
    srv.seg = null;
    h.off.resumeDownload('wp');
    expect(wl.request).toHaveBeenCalledTimes(2);
    await h.settle();
    expect(h.entry('wp').state).toBe('done');
    expect(wl.held).toBe(0);
  });

  it('a copy that fails for good releases the lock', async () => {
    const wl = wakeLock();
    visibility();
    const h = await bootOffline({ supported: (mime) => !/hvc1/.test(mime) });
    const m = film('wf');
    jellyfinHls(h, m, { segs: 3 });
    h.off.queueDownload(m, 'original');
    expect(wl.request).toHaveBeenCalledTimes(1);
    await h.settle();
    expect(h.entry('wf').state).toBe('error');
    expect(wl.sentinels).toHaveLength(1);
    expect(wl.held).toBe(0);
  });

  it('a copy parked after its retries releases the lock', async () => {
    const wl = wakeLock();
    visibility();
    const h = await bootOffline();
    const m = film('wn');
    const srv = jellyfinHls(h, m, { segs: 3 });
    srv.seg = (i) => (i === 1 ? h.net.networkError() : undefined);
    h.off.queueDownload(m, 'original');
    await h.settle();
    expect(wl.held).toBe(1);   // still trying
    for (const wait of [5000, 15000, 60000]) {
      await h.clock.tick(wait);
      await h.settle(10);
    }
    expect(h.entry('wn').state).toBe('paused');
    expect(wl.held).toBe(0);
  });

  it('iOS drops the lock when the app is hidden: asked again on return, not while hidden', async () => {
    const wl = wakeLock();
    const vis = visibility();
    const h = await bootOffline();
    const m = film('wv');
    const srv = jellyfinHls(h, m, { segs: 4 });
    srv.seg = (i) => (i === 1 ? h.net.hang() : undefined);
    h.off.queueDownload(m, 'original');
    await h.settle();
    vis.hide();
    await wl.sentinels[0].release();   // what the browser does on hide
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(1);
    vis.show();
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(2);
    expect(wl.held).toBe(1);
    h.off.pauseDownload('wv');
    await h.settle();
    expect(wl.held).toBe(0);
    // nothing running: a later return asks for nothing
    vis.hide();
    vis.show();
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(2);
  });

  it('refused (a queue resumed without a tap): the copy runs on, and the next tap asks once more', async () => {
    const wl = wakeLock({ refuse: true });
    visibility();
    const h = await bootOffline();
    const m = film('wr');
    const srv = jellyfinHls(h, m, { segs: 6 });
    let go;
    srv.seg = (i) => (i === 3 ? new Promise((r) => (go = r)) : undefined);
    h.off.queueDownload(m, 'original');
    await h.settle();
    // three segments stored meanwhile, and no request per segment
    expect(h.entry('wr')).toMatchObject({ state: 'downloading', done: 3 });
    expect(wl.request).toHaveBeenCalledTimes(1);
    // a tap that is refused too is not followed by another request:
    // not from the next stored segment, not from the next tap
    document.body.click();
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(2);
    srv.seg = (i) => (i === 5 ? h.net.hang() : undefined);
    go(new Response(new Uint8Array([1]), { status: 200, headers: { 'Content-Type': 'video/mp4' } }));
    await h.settle();
    expect(h.entry('wr')).toMatchObject({ state: 'downloading', done: 5 });
    expect(wl.request).toHaveBeenCalledTimes(2);
    document.body.click();
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(2);
    h.off.pauseDownload('wr');
    await h.settle();
    // the queue ended: a tap asks for nothing
    wl.refuse = false;
    h.off.resumeDownload('wr');
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(3);
    expect(wl.held).toBe(1);
    h.off.pauseDownload('wr');
    await h.settle();
    document.body.click();
    await h.settle(5);
    expect(wl.request).toHaveBeenCalledTimes(3);
    expect(wl.held).toBe(0);
  });

  it('refused, then granted on the next tap', async () => {
    const wl = wakeLock({ refuse: true });
    visibility();
    const h = await bootOffline();
    const m = film('wg');
    const srv = jellyfinHls(h, m, { segs: 3 });
    srv.seg = (i) => (i === 1 ? h.net.hang() : undefined);
    h.off.queueDownload(m, 'original');
    await h.settle();
    wl.refuse = false;
    document.body.click();
    await h.settle(5);
    expect(wl.held).toBe(1);
    h.off.pauseDownload('wg');
    await h.settle();
    expect(wl.held).toBe(0);
  });

  it('a stalled copy does not keep the screen lit: 5 minutes without a segment let go, the next segment takes it again', async () => {
    const wl = wakeLock();
    visibility();
    const h = await bootOffline();
    const m = film('ws');
    const srv = jellyfinHls(h, m, { segs: 4 });
    let go;
    srv.seg = (i) => (i === 2 ? new Promise((r) => (go = r)) : undefined);
    h.off.queueDownload(m, 'original');
    await h.settle();
    expect(h.entry('ws').done).toBe(2);
    await h.clock.tick(5 * 60 * 1000 - 1);
    expect(wl.held).toBe(1);
    await h.clock.tick(1);
    expect(wl.held).toBe(0);
    expect(h.entry('ws').state).toBe('downloading');
    srv.seg = null;
    go(new Response(new Uint8Array([1]), { status: 200, headers: { 'Content-Type': 'video/mp4' } }));
    await h.settle();
    expect(h.entry('ws').state).toBe('done');
    expect(wl.request).toHaveBeenCalledTimes(2);
    expect(wl.held).toBe(0);
  });

  it('a lock granted after the queue ended is released at once', async () => {
    const wl = wakeLock();
    visibility();
    const h = await bootOffline({ supported: (mime) => !/hvc1/.test(mime) });
    let grant;
    const real = wl.request.getMockImplementation();
    wl.request.mockImplementation((t) => new Promise((r) => (grant = () => r(real(t)))));
    const m = film('wl');
    jellyfinHls(h, m, { segs: 2 });
    h.off.queueDownload(m, 'original');
    await h.settle();
    expect(h.entry('wl').state).toBe('error');
    grant();
    await h.settle(5);
    expect(wl.sentinels).toHaveLength(1);
    expect(wl.held).toBe(0);
  });

  it('no wake lock in the browser: the copy downloads as before', async () => {
    visibility();
    expect('wakeLock' in navigator).toBe(false);
    const h = await bootOffline();
    const m = film('w0');
    jellyfinHls(h, m, { segs: 2 });
    h.off.queueDownload(m, 'original');
    await h.settle();
    expect(h.entry('w0').state).toBe('done');
  });
});
