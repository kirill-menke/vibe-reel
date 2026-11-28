/* The desktop player's Episodes popover (web/src/player/EpisodePanel.svelte):
 * the season of the episode that is playing, to switch episode without
 * leaving the player. It asks Jellyfin for that season's episodes that have a
 * file, names the playing one and the watched ones, and hands a clicked row to
 * the player. The list is kept while the same episode plays.
 *
 * The component is mounted in the web build against a fake Jellyfin
 * (mockFetch); what WebPlayer does with a pick is e2e (8e-web-episodes). */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { freshImport } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';

const TICKS = 10000000;
/** @type {any} */
let m;
/** @type {any[]} */
let comps = [];
afterEach(() => {
  for (const c of comps) {
    try {
      m.svelte.unmount(c);
    } catch {}
  }
  comps = [];
  document.body.innerHTML = '';
});

const ep = (/** @type {number} */ n, /** @type {string} */ Name, /** @type {Record<string, any>} */ o = {}) => ({
  Id: 'e' + n, Type: 'Episode', Name, IndexNumber: n, ParentIndexNumber: 2, SeriesId: 'show1', SeasonId: 'season2', RunTimeTicks: (40 + n) * 60 * TICKS, UserData: {}, ...o
});
const SEASON = [ep(1, 'Cold Open', { UserData: { Played: true } }), ep(2, 'Hollow Signal'), ep(3, 'Last Train', { UserData: { Played: true } }), ep(4, 'Terminus')];

async function load() {
  // the transitions' WAAPI calls end at once (happy-dom never ends one)
  const animate = Element.prototype.animate;
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (/** @type {any[]} */ ...a) {
    const an = animate.apply(/** @type {any} */ (this), /** @type {any} */ (a));
    queueMicrotask(() => an.finish());
    return an;
  });
  Element.prototype.scrollIntoView = vi.fn();
  m = await freshImport({
    modules: {
      svelte: 'node_modules/svelte/src/index-client.js',
      Panel: 'web/src/player/EpisodePanel.svelte',
      player: 'src/lib/player.svelte.js'
    }
  });
  return mockFetch();
}

/** the panel, opened while `playing` plays */
function open(/** @type {any} */ playing) {
  m.player.P.item = playing;
  const onpick = vi.fn();
  const onclose = vi.fn();
  const target = document.createElement('div');
  document.body.append(target);
  const c = m.svelte.mount(m.Panel.default, { target, props: { onpick, onclose } });
  comps.push(c);
  m.svelte.flushSync();
  return { target, onpick, onclose, close: () => (m.svelte.unmount(c), target.remove()) };
}
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  m.svelte.flushSync();
};
const rows = (/** @type {Element} */ t) =>
  [...t.querySelectorAll('.option')].map((o) => ({
    title: o.querySelector('.option__title')?.textContent,
    sub: o.querySelector('.option__sub')?.textContent || '',
    time: o.querySelector('.option__time')?.textContent,
    current: o.getAttribute('aria-current') === 'true'
  }));
const asked = (/** @type {any} */ net) => net.calls.filter((/** @type {any} */ c) => c.path === '/Shows/show1/Episodes');

describe('web player: the Episodes popover', () => {
  it('lists the playing episode’s season: number · title, runtime, Now playing, Watched', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target } = open(SEASON[1]);
    expect(target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Episodes');
    expect(target.querySelector('.panel__title')?.textContent).toBe('Season 2');
    expect(target.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading');
    await settle();
    expect(rows(target)).toEqual([
      { title: '1 · Cold Open', sub: 'Watched', time: '41m', current: false },
      { title: '2 · Hollow Signal', sub: 'Now playing', time: '42m', current: true },
      { title: '3 · Last Train', sub: 'Watched', time: '43m', current: false },
      { title: '4 · Terminus', sub: '', time: '44m', current: false }
    ]);
    expect(target.querySelector('[role="status"]')).toBeNull();
    const q = new URLSearchParams(asked(net)[0].query);
    expect(q.get('SeasonId')).toBe('season2');
    expect(q.get('IsMissing')).toBe('false');   // only episodes with a file: every row plays
    expect(q.get('UserId')).toBe('u1');
    expect(q.has('Season')).toBe(false);
  });

  it('a click on a row hands that episode to the player', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target, onpick } = open(SEASON[1]);
    await settle();
    /** @type {HTMLElement} */ (target.querySelectorAll('.option')[3]).click();
    expect(onpick).toHaveBeenCalledTimes(1);
    expect(onpick.mock.calls[0][0].Id).toBe('e4');
  });

  it('the list arrives after the panel took focus on Close: focus moves on to the playing row', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target } = open(SEASON[1]);
    /** @type {HTMLElement} */ (target.querySelector('.closebtn')).focus();
    await settle();
    expect(document.activeElement?.querySelector('.option__title')?.textContent).toBe('2 · Hollow Signal');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('focus the user put elsewhere stays there when the list arrives', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const other = document.createElement('button');
    document.body.append(other);
    const { target } = open(SEASON[1]);
    other.focus();
    await settle();
    expect(rows(target)).toHaveLength(4);
    expect(document.activeElement).toBe(other);
  });

  it('opened again while the same episode plays it does not ask again; another episode asks', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const a = open(SEASON[1]);
    await settle();
    a.close();
    const b = open(SEASON[1]);
    expect(rows(b.target)).toHaveLength(4);   // at once, no spinner
    expect(asked(net)).toHaveLength(1);
    await settle();   // its slide-in ends before it goes
    b.close();
    const c = open(SEASON[2]);
    expect(rows(c.target)).toHaveLength(0);
    await settle();
    expect(asked(net)).toHaveLength(2);
    expect(rows(c.target).find((r) => r.current)?.title).toBe('3 · Last Train');
  });

  it('a failed request says so in one line, and the next opening tries again', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', net.status(500));
    const a = open(SEASON[1]);
    await settle();
    expect(a.target.querySelector('[role="status"]')?.textContent).toBe('Couldn’t load the episodes');
    expect(rows(a.target)).toHaveLength(0);
    a.close();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const b = open(SEASON[1]);
    await settle();
    expect(rows(b.target)).toHaveLength(4);
  });

  it('specials are headed Specials; without a season id it asks by season number', async () => {
    const net = await load();
    const special = ep(1, 'Behind the Line', { ParentIndexNumber: 0, SeasonId: undefined });
    net.on('GET', '/Shows/show1/Episodes', { Items: [special], TotalRecordCount: 1 });
    const { target } = open(special);
    expect(target.querySelector('.panel__title')?.textContent).toBe('Specials');
    await settle();
    const q = new URLSearchParams(asked(net)[0].query);
    expect(q.get('Season')).toBe('0');
    expect(q.has('SeasonId')).toBe(false);
  });
});
