/* stageTaps (web/src/player/stage.js): the web player's picture under a
 * finger. A tap shows the controls or takes them away and never pauses; quick
 * taps on one half seek. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stageTaps } from '../../web/src/player/stage.js';

describe('stageTaps', () => {
  /** @type {boolean} */ let up;
  /** @type {boolean} */ let can;
  /** @type {string[]} */ let did;
  /** @type {ReturnType<typeof stageTaps>} */ let tp;
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    up = false;
    can = true;
    did = [];
    tp = stageTaps({
      up: () => up,
      show: () => ((up = true), did.push('show')),
      hide: () => ((up = false), did.push('hide')),
      seek: (side) => did.push(side),
      can: () => can
    });
  });
  afterEach(() => vi.useRealTimers());

  it('the first tap shows the controls at once and nothing follows; the next one hides them', () => {
    tp.tap('right');
    expect(did).toEqual(['show']);
    vi.advanceTimersByTime(5000);
    expect(did).toEqual(['show']);
    tp.tap('right');
    expect(did).toEqual(['show']); // it may be the first of two
    vi.advanceTimersByTime(300);
    expect(did).toEqual(['show', 'hide']);
  });

  it('two quick taps seek to their side, a third once more; the controls the first one raised are gone', () => {
    tp.tap('left');
    vi.advanceTimersByTime(200);
    tp.tap('left');
    vi.advanceTimersByTime(600); // a run has longer than a double tap
    tp.tap('left');
    vi.advanceTimersByTime(5000);
    expect(did).toEqual(['show', 'hide', 'left', 'left']);
    tp.tap('left'); // the run is over: a first tap again
    expect(did.slice(4)).toEqual(['show']);
  });

  it('with the controls already up, a double tap seeks and leaves them', () => {
    up = true;
    tp.tap('right');
    vi.advanceTimersByTime(299);
    tp.tap('right');
    vi.advanceTimersByTime(5000);
    expect(did).toEqual(['right']);
    expect(up).toBe(true);
  });

  it('one tap on each half is no double tap', () => {
    tp.tap('left');
    vi.advanceTimersByTime(100);
    tp.tap('right');
    vi.advanceTimersByTime(300);
    expect(did).toEqual(['show', 'hide']);
  });

  it('a card that comes up meanwhile (loading, an error) drops the waiting hide', () => {
    up = true;
    tp.tap('left');
    can = false;
    vi.advanceTimersByTime(1000);
    expect(did).toEqual([]);
  });
});
