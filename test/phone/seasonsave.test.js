/* Saving a season's unwatched episodes in one go (the show page's Download):
 * phone/src/lib/seasonsave.js picks the set and builds the action,
 * offline.svelte.js queueDownload() takes the list.
 *
 * What a user relies on: the set is what is left to watch and not on the
 * iPhone yet; the batch is one toast and downloads in episode order (the
 * Downloads list puts a show's episodes in watch order itself, lib/dlgroups.js);
 * the action says where the season's copies stand. */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { bootOffline, jellyfinHls } from '../helpers/offline.js';
import { episode } from '../helpers/media.js';

const SEASONSAVE = path.resolve(import.meta.dirname, '../../phone/src/lib/seasonsave.js');

/* E1…En of one season; `played` lists the watched episode numbers */
const season = (n, played = []) =>
  Array.from({ length: n }, (_, i) => episode({ Id: 'e' + (i + 1), Name: 'Episode ' + (i + 1), IndexNumber: i + 1, UserData: { Played: played.includes(i + 1) } }));
const entry = (id, state, o = {}) => ({ id, user: 'u1', dir: 'u1.' + id, type: 'Episode', title: id, line: '', quality: 'original', state, error: null, done: 0, total: 0, bytes: 0, est: 0, added: 1, pos: 0, dur: 0, posAt: 0, sync: false, ...o });

/* the offline module and seasonsave.js in one module graph */
async function boot(o) {
  const h = await bootOffline(o);
  return { h, ss: await import(/* @vite-ignore */ SEASONSAVE) };
}
const ids = (list) => list.map((e) => e.Id);

describe('the set a tap saves', () => {
  it('is the unwatched episodes that are not on the iPhone or on their way', async () => {
    const { ss } = await boot({ index: [entry('e3', 'done'), entry('e4', 'queued'), entry('e5', 'paused')] });
    expect(ids(ss.seasonToSave(season(8, [1, 2])))).toEqual(['e6', 'e7', 'e8']);
  });

  it('takes a failed copy again, and leaves another account’s copy out of the count', async () => {
    const { ss } = await boot({ index: [entry('e1', 'error', { error: 'Failed' }), entry('e2', 'done', { user: 'u2', dir: 'u2.e2' })] });
    expect(ids(ss.seasonToSave(season(3)))).toEqual(['e1', 'e2', 'e3']);
  });

  it('is every episode not saved yet once the whole season is watched', async () => {
    const { ss } = await boot({ index: [entry('e2', 'done')] });
    expect(ids(ss.seasonToSave(season(3, [1, 2, 3])))).toEqual(['e1', 'e3']);
  });
});

describe('the action on the show page', () => {
  it('is absent without episodes', async () => {
    const { ss } = await boot();
    expect(ss.seasonAction([])).toBe(null);
  });

  it('Download opens the sheet with the set, in episode order', async () => {
    const { h, ss } = await boot();
    const a = ss.seasonAction(season(4, [1]));
    expect(a).toMatchObject({ id: 'download', label: 'Download', icon: 'download' });
    expect(a.on).toBeUndefined();
    a.onclick();
    expect(h.R.sheet.name).toBe('offline');
    expect(ids(h.R.sheet.params.items)).toEqual(['e2', 'e3', 'e4']);
  });

  it('Downloading carries the running copy’s ring and leads to Downloads', async () => {
    // (a relaunch re-queues a copy that was running, so it is set running here)
    const { h, ss } = await boot({ index: [entry('e2', 'done'), entry('e3', 'queued', { done: 3, total: 12 }), entry('e4', 'queued')] });
    h.entry('e3').state = 'downloading';
    const a = ss.seasonAction(season(4, [1]));
    expect(a).toMatchObject({ id: 'download', label: 'Downloading' });
    expect(a.p).toBe(0.25);
    // the ring follows the entry without a new action object
    h.entry('e3').done = 6;
    expect(a.p).toBe(0.5);
    a.onclick();
    expect(h.R.stacks[h.R.tab].at(-1).name).toBe('downloads');
  });

  it('Waiting while copies are queued, Paused when the rest is paused: no ring', async () => {
    let { ss } = await boot({ index: [entry('e2', 'queued'), entry('e3', 'paused')] });
    expect(ss.seasonAction(season(3))).toMatchObject({ label: 'Waiting', p: null });
    ({ ss } = await boot({ index: [entry('e2', 'done'), entry('e3', 'paused', { done: 2, total: 4 })] }));
    expect(ss.seasonAction(season(3))).toMatchObject({ label: 'Paused', p: null });
  });

  it('Downloaded once nothing is left to save, although watched episodes were never saved', async () => {
    const { h, ss } = await boot({ index: [entry('e2', 'done'), entry('e3', 'done')] });
    const a = ss.seasonAction(season(3, [1]));
    expect(a).toMatchObject({ id: 'download', label: 'Downloaded', icon: 'check-circle', on: true });
    a.onclick();
    expect(h.R.stacks[h.R.tab].at(-1).name).toBe('downloads');
  });

  it('offers Download again after a copy failed', async () => {
    const { ss } = await boot({ index: [entry('e1', 'done'), entry('e2', 'error', { error: 'Failed' })] });
    expect(ss.seasonAction(season(2))).toMatchObject({ label: 'Download' });
  });
});

describe('queueDownload with a list', () => {
  it('queues in the list’s order under one stamp with one toast, and downloads in that order', async () => {
    const { h } = await boot();
    const eps = season(3);
    const order = [];
    for (const e of eps) jellyfinHls(h, e, { segs: 2 }).seg = () => void order.push(e.Id);
    h.off.queueDownload(eps, 4000000);
    const idx = h.index();
    expect(idx.map((e) => [e.id, e.quality])).toEqual([['e1', 4000000], ['e2', 4000000], ['e3', 4000000]]);
    expect(new Set(idx.map((e) => e.added)).size).toBe(1);
    expect(h.toast.toastState.msg).toBe('Downloading 3 episodes — keep VibeReel open until they’re done');
    // one at a time, the first of the list first
    expect(h.off.OFF.list.map((e) => e.state)).toEqual(['downloading', 'queued', 'queued']);
    await h.settle(200);
    expect(order).toEqual(['e1', 'e1', 'e2', 'e2', 'e3', 'e3']);
    expect(h.off.OFF.list.map((e) => e.state)).toEqual(['done', 'done', 'done']);
  });

  it('leaves what is saved or on its way alone, replaces a failed copy, and names a single new one', async () => {
    const { h } = await boot({ index: [entry('e1', 'done', { added: 5 }), entry('e2', 'error', { error: 'Failed', added: 5 })] });
    const eps = season(2);
    jellyfinHls(h, eps[1], { segs: 1 });
    h.off.queueDownload(eps, 'original');
    expect(h.toast.toastState.msg).toBe('Downloading “Episode 2” — keep VibeReel open until it’s done');
    expect(h.off.OFF.list.map((e) => [e.id, e.state === 'error'])).toEqual([['e1', false], ['e2', false]]);
    expect(h.entry('e1').added).toBe(5);
    await h.settle();
    expect(h.entry('e2').state).toBe('done');
  });

  it('says so when everything in the list is already there', async () => {
    const { h } = await boot({ index: [entry('e1', 'done'), entry('e2', 'done')] });
    h.off.queueDownload(season(2), 'original');
    expect(h.toast.toastState.msg).toBe('Already downloaded');
    expect(h.off.OFF.list.length).toBe(2);
  });
});
