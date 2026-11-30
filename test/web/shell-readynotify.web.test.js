/* lane shell: web/src/lib/readynotify.js — the system notification for a
 * title that became ready while the tab was in the background. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { notifyReady, closeReady } from '../../web/src/lib/readynotify.js';

/** @type {any[]} */
let made = [];
/** @param {NotificationPermission} permission */
const install = (permission) => {
  made = [];
  class N {
    static permission = permission;
    /** @param {string} title @param {NotificationOptions} opts */
    constructor(title, opts) {
      Object.assign(this, { title, body: opts.body, tag: opts.tag, closed: false });
      made.push(this);
    }
    close() {
      this.closed = true;
    }
  }
  vi.stubGlobal('Notification', N);
};

/** @param {Partial<VR.LandedEntry>} o @returns {VR.LandedEntry} */
const entry = (o) => ({ key: 'movie:1', id: 'jf1', jfType: 'Movie', type: 'movie', title: 'Dune', year: 2021, poster: null, eps: [], at: 0, seen: false, ...o });

describe('the ready notification', () => {
  beforeEach(() => closeReady());
  afterEach(() => vi.unstubAllGlobals());

  it('says nothing without the permission', () => {
    install('default');
    notifyReady([entry({})]);
    install('denied');
    notifyReady([entry({})]);
    expect(made).toEqual([]);
  });

  it('names the title, and for a show the episodes that landed, one per entry', () => {
    install('granted');
    notifyReady([entry({}), entry({ key: 'tv:7', type: 'tv', jfType: 'Series', title: 'Northern Line', eps: ['1x3', '1x4'] })]);
    expect(made.map(({ title, body, tag }) => ({ title, body, tag }))).toEqual([
      { title: 'Ready to watch', body: 'Dune', tag: 'movie:1' },
      { title: 'Ready to watch', body: 'Northern Line · Season 1 · 2 new episodes', tag: 'tv:7' }
    ]);
  });

  it('looking at the tab closes every one still up', () => {
    install('granted');
    notifyReady([entry({}), entry({ key: 'movie:2', title: 'Iron Tide' })]);
    closeReady();
    expect(made.map((n) => n.closed)).toEqual([true, true]);
  });
});
