/* activity.svelte.js in the web build, with the tab in the background.
 *
 * docs/web/ARCHITECTURE.md (lib/urlsync.svelte.js): App.svelte leaves the
 * activity timer running in a hidden tab and tick() decides: "a hidden tab
 * polls every 30 s while a grab is in the feed, and for 10 min after the user
 * asked for a title (boostActivity()), whose grab may not be in the feed yet
 * when the tab is left"; "with nothing in flight and nothing just asked for
 * … a hidden tab asks for nothing". The tab title's "Ready: <title>" depends
 * on these polls.
 *
 * Fresh module graph and a fake clock per test, as test/shared/activity.poll.test.js. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';
import { useClock } from '../helpers/time.js';

/** @type {any} */
let A;
/** @type {any} */
let clock;
/** @type {number} */
let t0;
/** @type {number[]} */
let times;
/** @type {() => { items: any[] }} */
let answer;

const hide = (/** @type {boolean} */ hidden) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });

beforeEach(async () => {
  const m = await freshImport({ modules: { activity: 'src/lib/activity.svelte.js' } });
  A = m.activity;
  clock = useClock();
  t0 = Date.now();
  times = [];
  answer = () => ({ items: [] });
  mockFetch().on('GET', '/api/activity', () => {
    times.push(Date.now() - t0);
    return answer();
  });
});

afterEach(() => {
  A.stopActivity();
  delete (/** @type {any} */ (document).hidden);
});

const grab = (/** @type {Record<string, any>} */ o = {}) => ({ id: 1, type: 'movie', title: 'Harbor Lights', status: 'queued', progress: 0, download_speed: 0, media_id: '1', ...o });
const after = (/** @type {number} */ ms) => times.filter((x) => x > ms);

describe('a hidden tab', () => {
  it('asks for nothing with an empty feed and nothing just asked for', async () => {
    A.startActivity();
    await clock.tick(1000);
    hide(true);
    await clock.tick(5 * 60 * 1000);
    expect(after(1000)).toEqual([]);
  });

  it('polls every 30 s while a grab is in the feed, and stops when the last one has left', async () => {
    answer = () => ({ items: [grab({ status: 'downloading', download_speed: 1e6 })] });
    A.startActivity();
    await clock.tick(1000);
    hide(true);
    await clock.tick(91000);
    expect(after(1000)).toEqual([32000, 64000]); // the 4 s ticks that fall 30 s after the last try
    answer = () => ({ items: [] });
    await clock.tick(4 * 60 * 1000);
    expect(after(92000)).toEqual([96000]); // the poll that sees it gone is the last
  });

  it('a title asked for just before the tab was left: polls go on until its grab shows, then for as long as it is there', async () => {
    A.startActivity();
    await clock.tick(1000);
    A.boostActivity(); // Add to library; the feed is still empty
    hide(true);
    await clock.tick(40000);
    expect(after(1000)).toEqual([32000]);
    answer = () => ({ items: [grab()] });
    // well past the 10 min after the add: the grab keeps the poll alive now
    await clock.tick(20 * 60 * 1000);
    expect(after(40000).slice(0, 2)).toEqual([64000, 96000]);
    expect(after(15 * 60 * 1000).length).toBeGreaterThan(0);
  });

  it('a title asked for whose grab never shows: the polls end 10 min after the add', async () => {
    A.startActivity();
    await clock.tick(1000);
    A.boostActivity();
    hide(true);
    await clock.tick(30 * 60 * 1000);
    const got = after(1000);
    expect(got.slice(0, 3)).toEqual([32000, 64000, 96000]);
    expect(got.at(-1)).toBeGreaterThan(9 * 60 * 1000);
    expect(got.at(-1)).toBeLessThanOrEqual(10 * 60 * 1000 + 1000);
  });
});
