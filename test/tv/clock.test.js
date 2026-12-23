/* clock.svelte.js (TV): "1h 54m left · ends 22:41" on Home and the detail pages. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clock, endsLine, watchClock } from '../../src/lib/clock.svelte.js';
import { sec } from '../helpers/time.js';

const min = (n) => sec(n * 60);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 23, 20, 47, 0));
});
afterEach(() => vi.useRealTimers());

describe('endsLine', () => {
  let stop;
  beforeEach(() => (stop = watchClock()));
  afterEach(() => stop());

  it.each([
    ['not started: from the top', { RunTimeTicks: min(174) }, 'ends 23:41'],
    ['a resume point: what is left', { RunTimeTicks: min(174), UserData: { PlaybackPositionTicks: min(60) } }, '1h 54m left · ends 22:41'],
    ['30 s in is not a resume point (no Resume button either)', { RunTimeTicks: min(174), UserData: { PlaybackPositionTicks: sec(30) } }, 'ends 23:41'],
    ['past midnight', { RunTimeTicks: min(200) }, 'ends 00:07'],
    ['a position at or past the end starts over', { RunTimeTicks: min(60), UserData: { PlaybackPositionTicks: min(60) } }, 'ends 21:47'],
    ['no runtime: nothing to say', {}, '']
  ])('%s', (_, item, text) => expect(endsLine(item)).toBe(text));
});

describe('watchClock', () => {
  it('moves the time on while any screen watches, and stops with the last one', () => {
    const a = watchClock();
    const b = watchClock();
    a();
    a();   // a second stop of the same watcher counts once
    vi.advanceTimersByTime(60000);
    expect(new Date(clock.now).getMinutes()).toBe(48);
    b();
    const at = clock.now;
    vi.advanceTimersByTime(600000);
    expect(clock.now).toBe(at);
    expect(vi.getTimerCount()).toBe(0);
  });
});
