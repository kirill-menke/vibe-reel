/* player.svelte.js playFeedStream() (phone): what a MediaSource-fed stream
 * sets up and which feeder failures still reach the player (lane r3-tv-unit,
 * mutation-backed: Stryker on player.svelte.js 461–951).
 *
 * CLAUDE.md (iPhone app): watch-while-downloading and offline copies are
 * "appended to a (Managed)MediaSource by segfeed.js … as a pending stream
 * (P.pending gates off every Jellyfin call)"; `open({ audioIndex, position,
 * jump, onFail })` "makes a fresh feeder". The feeder's jump() is its gap
 * jumping — a quiet seek, never the OSD. A failure only counts while it comes
 * from the feeder of the run on screen. Phone project only. */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { useClock } from '../helpers/time.js';
import { mockFetch } from '../helpers/fetch.js';
import { fakeVideo } from '../helpers/video.js';
import { warmPlayer } from '../helpers/player.js';
import { movie, source, video as vstream, audio } from '../helpers/media.js';

async function boot() {
  const m = await freshImport({ modules: { player: 'src/lib/player.svelte.js', nav: 'src/lib/nav.svelte.js' } });
  const clock = useClock();
  const net = mockFetch();
  const video = fakeVideo();
  m.player.setVideoEl(video);
  return { ...m, P: m.player.P, S: m.nav.S, clock, net, video };
}

function feedOpts(extra = {}) {
  const feeders = [];
  const o = {
    item: movie({ Name: 'Offline film' }),
    source: source([vstream(), audio()]),
    open: vi.fn((args) => {
      const f = { url: 'blob:feed-' + (feeders.length + 1), managed: true, stop: vi.fn(), args };
      feeders.push(f);
      return f;
    }),
    exit: vi.fn(),
    checkpoint: vi.fn(),
    ...extra
  };
  return { o, feeders };
}

describe('playFeedStream (phone)', () => {
  beforeAll(warmPlayer, 120000);

  it('the slice: a synthetic item named like the title, no session, DirectPlay', async () => {
    const h = await boot();
    h.P.sessionId = 'ps-old';
    h.P.playMethod = 'Transcode';
    const { o } = feedOpts();
    h.player.playFeedStream(o);
    expect(h.P.item).toEqual({ Id: null, Name: 'Offline film' });
    expect(h.P.sessionId).toBe('');
    expect(h.P.playMethod).toBe('DirectPlay');
  });

  it("the feeder's jump() is a quiet seek (gap jumping never raises the OSD)", async () => {
    const h = await boot();
    const { o, feeders } = feedOpts();
    h.player.playFeedStream(o);
    h.P.osdShown = false;
    feeders[0].args.jump(42.05);
    expect(h.video.seeks.at(-1)).toBe(42.05);
    expect(h.P.osdShown).toBe(false);
    expect(feeders[0].args.position()).toBe(42.05);   // position = effectivePos: the seek target
  });

  it("an earlier playFeedStream's feeder failing raises no card over the new one", async () => {
    const h = await boot();
    const a = feedOpts();
    h.player.playFeedStream(a.o);
    const b = feedOpts();
    h.player.playFeedStream(b.o);
    a.feeders[0].args.onFail({ message: 'old run' });
    expect(h.P.error).toBeNull();
    b.feeders[0].args.onFail({ message: 'this run' });
    expect(h.P.error).not.toBeNull();
  });

  it('a managed feeder turns remote playback off; a trailer source that is not managed leaves it on', async () => {
    const h = await boot();
    const { o } = feedOpts();
    h.player.playFeedStream(o);
    expect(h.video.disableRemotePlayback).toBe(true);
    h.player.exitPlayer();
    const unmanaged = feedOpts();
    unmanaged.o.open = vi.fn((args) => ({ url: 'blob:x', managed: false, stop: vi.fn(), args }));
    h.player.playFeedStream(unmanaged.o);
    expect(h.video.disableRemotePlayback).toBe(false);
  });
});

/* A copy saved on the iPhone whose next episode is saved too (feedNext): the
 * player's Up Next works without the server, and the roll-on tells the copy
 * where it ended before the next one starts. */
describe('feedNext (phone): saved episodes roll on', () => {
  beforeAll(warmPlayer, 120000);

  const DUR = 3600;   // the source's own runtime: an end short of it would be a broken stream
  const nextItem = () => ({ Id: null, Name: 'Part 2', Type: 'Episode', SeriesName: 'Harbor', ParentIndexNumber: 1, IndexNumber: 2 });

  async function bootRow({ storage, withNext = true } = {}) {
    const m = await freshImport({ storage: storage || {}, modules: { player: 'src/lib/player.svelte.js', nav: 'src/lib/nav.svelte.js' } });
    const clock = useClock();
    const net = mockFetch();
    const video = fakeVideo();
    m.player.setVideoEl(video);
    const h = { ...m, P: m.player.P, S: m.nav.S, clock, net, video };
    const under = h.S.base;   // the page the copy is started from: the player lowers onto it
    Object.assign(h, { under });
    const run = feedOpts();
    /** @type {{ resolve: (ok: boolean) => void }[]} */
    const plays = [];
    const next = { item: nextItem(), play: vi.fn(() => new Promise((resolve) => plays.push({ resolve }))) };
    h.player.playFeedStream(run.o);
    if (withNext) h.player.feedNext(next);
    video.setDuration(DUR);
    video.setReadyState(1);
    video.emit('loadedmetadata');
    await clock.flush();
    video.setReadyState(4);
    await clock.flush();
    return { h, run, next, plays };
  }
  const at = (h, t) => {
    h.video.setTime(t);
    h.video.emit('timeupdate');
  };

  it('Up Next shows in the last 20 s and the end of the file rolls on: the copy is told where it ended, the next one loads under its card', async () => {
    const { h, run, next } = await bootRow();
    expect(h.P.next).toEqual(nextItem());
    at(h, DUR - 21);
    expect(h.player.upNextVisible()).toBe(false);
    at(h, DUR - 20);
    expect(h.player.upNextVisible()).toBe(true);
    expect(h.player.upNextLeft()).toBe(20);
    h.video.setTime(DUR);
    h.video.end();
    expect(run.o.exit).toHaveBeenCalledWith(DUR, DUR, true);
    expect(next.play).toHaveBeenCalledTimes(1);
    expect(h.S.screen).toBe('player');
    expect(h.P.loading).toBe(true);
    expect(h.P.loadingItem).toEqual(nextItem());
    expect(h.P.next).toBeNull();
    expect(h.net.calls).toEqual([]);   // nothing asked of the server, before or at the roll
  });

  it('the next copy takes over the player; closing then tells only that copy', async () => {
    const { h, run, next, plays } = await bootRow();
    h.video.setTime(DUR);
    h.video.end();
    const second = feedOpts();
    h.player.playFeedStream(second.o);   // what play() does once it has read the copy
    plays[0].resolve(true);
    await h.clock.flush();
    expect(run.feeders[0].stop).toHaveBeenCalled();
    expect(h.video.src).toBe('blob:feed-1');   // the second run's first feeder
    expect(h.S.screen).toBe('player');
    h.player.exitPlayer();
    expect(run.o.exit).toHaveBeenCalledTimes(1);
    expect(second.o.exit).toHaveBeenCalledTimes(1);
    expect(next.play).toHaveBeenCalledTimes(1);
    expect(h.S.screen).toBe(h.under);
  });

  it('Play now before the end reports the real position, once, however often it is tapped', async () => {
    const { h, run, next } = await bootRow();
    at(h, DUR - 12);
    h.player.playNext();
    h.player.playNext();
    expect(run.o.exit).toHaveBeenCalledTimes(1);
    expect(run.o.exit).toHaveBeenCalledWith(DUR - 12, DUR, true);
    expect(next.play).toHaveBeenCalledTimes(1);
  });

  it('the next copy cannot start: the player closes over the list', async () => {
    const { h, run, plays } = await bootRow();
    h.video.setTime(DUR);
    h.video.end();
    plays[0].resolve(false);
    await h.clock.flush();
    expect(h.S.screen).toBe(h.under);
    expect(h.P.loading).toBe(false);
    expect(h.P.pending).toBe(false);
    expect(run.o.exit).toHaveBeenCalledTimes(1);   // not told a second time
    expect(run.feeders[0].stop).toHaveBeenCalled();
  });

  it('closed while the next copy loads: over the list, and a late answer changes nothing', async () => {
    const { h, run, plays } = await bootRow();
    h.video.setTime(DUR);
    h.video.end();
    h.player.exitPlayer();
    expect(h.S.screen).toBe(h.under);
    expect(run.o.exit).toHaveBeenCalledTimes(1);
    plays[0].resolve(false);
    await h.clock.flush();
    expect(h.S.screen).toBe(h.under);
  });

  it('Autoplay next episode off: the card waits on the last frame; Watch credits then closes', async () => {
    const { h, run, next } = await bootRow({ storage: { 'reel.settings': JSON.stringify({ autoplayNext: false }) } });
    at(h, DUR - 5);
    expect(h.player.upNextVisible()).toBe(true);
    h.video.setTime(DUR);
    h.video.end();
    expect(next.play).not.toHaveBeenCalled();
    expect(h.S.screen).toBe('player');
    h.player.dismissUpNext();
    expect(h.S.screen).toBe(h.under);
    expect(run.o.exit).toHaveBeenCalledWith(DUR, DUR, true);
    expect(next.play).not.toHaveBeenCalled();
  });

  it('Retry (a fresh feeder) keeps the next episode', async () => {
    const { h, run } = await bootRow();
    h.player.retryPlayback();
    expect(run.feeders).toHaveLength(2);
    expect(h.P.next).toEqual(nextItem());
  });

  it('a copy with nothing saved after it: no card, and its end closes the player as before', async () => {
    const { h, run } = await bootRow({ withNext: false });
    expect(h.P.next).toBeNull();
    at(h, DUR - 5);
    expect(h.player.upNextVisible()).toBe(false);
    h.video.setTime(DUR);
    h.video.end();
    expect(h.S.screen).toBe(h.under);
    expect(run.o.exit).toHaveBeenCalledWith(DUR, DUR, true);
  });
});
