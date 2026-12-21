/* player.svelte.js reportStop() in the phone build: where a playback that is
 * closed before it shows a frame says it stopped.
 *
 * Jellyfin saves the position of a Stopped report as the resume point, and a
 * position of 0 clears it. Under the loading card the element still reads 0
 * (the seek to the resume point waits for the metadata), and under an error
 * card the stream may be gone: there the report carries the point the start
 * came from, or the last position that played. So a Resume that is closed
 * again at once (a slip of the finger, a slow link) keeps its place. */
import { describe, it, expect, beforeAll } from 'vitest';
import { startPlayer, warmPlayer } from '../helpers/player.js';

const TICKS = 10000000;
const stopped = (h) => h.net.callsTo('/Sessions/Playing/Stopped', 'POST').map((c) => c.body.PositionTicks);

describe('Stopped for a playback closed before its first frame', () => {
  beforeAll(warmPlayer, 120000);

  it('a resume closed under the loading card reports its resume point, not 0', async () => {
    const h = await startPlayer({ resumeSec: 2400, reach: 'src' });
    expect(h.P.loading).toBe(true);
    expect(h.video.currentTime).toBe(0);
    h.player.exitPlayer();
    await h.settle();
    expect(stopped(h)).toEqual([2400 * TICKS]);
  });

  it('a start from the beginning closed under the loading card reports 0', async () => {
    const h = await startPlayer({ reach: 'src' });
    h.player.exitPlayer();
    await h.settle();
    expect(stopped(h)).toEqual([0]);
  });

  it('a resume that never started, closed from its error card, reports its resume point', async () => {
    const h = await startPlayer({ resumeSec: 2400, reach: 'src' });
    h.player.showPlayError('Playback never started');
    expect(h.P.loading).toBe(false);
    h.player.exitPlayer();
    await h.settle();
    expect(stopped(h)).toEqual([2400 * TICKS]);
  });

  it('once it plays, the playhead is what counts', async () => {
    const h = await startPlayer({ resumeSec: 2400 });
    await h.clock.tick(900);   // past the resume seek's garbage window
    h.video.advance(5);
    const at = h.video.currentTime;
    expect(at).toBeGreaterThan(0);
    h.player.exitPlayer();
    await h.settle();
    expect(stopped(h)).toEqual([Math.floor(at * TICKS)]);
  });
});
