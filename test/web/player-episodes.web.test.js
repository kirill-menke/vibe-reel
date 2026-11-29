/* The desktop player's Episodes popover (web/src/player/EpisodePanel.svelte):
 * the season of the episode that is playing, to switch episode without
 * leaving the player. It asks Jellyfin for that season's episodes that have a
 * file, names the playing one and the watched ones, and hands a clicked row to
 * the player. The list is kept while the same episode plays. For a show with
 * more than one season the heading is a button that lists the seasons; a
 * season picked there is listed in the same panel.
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
  // a show of one season, unless a test says otherwise (threeSeasons)
  return mockFetch().on('GET', '/Shows/show1/Seasons', { Items: [SEASONS[1]], TotalRecordCount: 1 });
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
const SEASONS = [1, 2, 3].map((n) => ({ Id: 'season' + n, Type: 'Season', Name: 'Season ' + n, IndexNumber: n, SeriesId: 'show1' }));
const THIRD = [1, 2].map((n) => ep(n, 'Later ' + n, { Id: 's3e' + n, ParentIndexNumber: 3, SeasonId: 'season3' }));
/** the show has three seasons; the episodes route answers by SeasonId */
function threeSeasons(/** @type {any} */ net, /** @type {any[]} */ third = THIRD) {
  net.on('GET', '/Shows/show1/Seasons', { Items: SEASONS, TotalRecordCount: 3 });
  net.on('GET', '/Shows/show1/Episodes', (/** @type {any} */ req) => {
    const Items = new URLSearchParams(req.query).get('SeasonId') === 'season3' ? third : SEASON;
    return { Items, TotalRecordCount: Items.length };
  });
}
const switchOf = (/** @type {Element} */ t) => /** @type {HTMLButtonElement | null} */ (t.querySelector('.panel__title button'));
const seasonRows = (/** @type {Element} */ t) =>
  [...t.querySelectorAll('[role="radiogroup"][aria-label="Season"] [role="radio"]')].map((o) => ({
    title: o.querySelector('.option__title')?.textContent,
    sub: o.querySelector('.option__sub')?.textContent || '',
    checked: o.getAttribute('aria-checked') === 'true'
  }));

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

  it('a show with one season, or whose seasons did not load, keeps a plain heading', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const a = open(SEASON[1]);
    await settle();
    expect(switchOf(a.target)).toBeNull();
    expect(a.target.querySelector('.panel__title')?.textContent).toBe('Season 2');
    a.close();
    net.on('GET', '/Shows/show2/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    net.on('GET', '/Shows/show2/Seasons', net.status(500));
    const b = open(ep(1, 'Elsewhere', { Id: 'x1', SeriesId: 'show2' }));
    await settle();
    expect(switchOf(b.target)).toBeNull();
  });

  it('several seasons: the heading is a button that lists them, the listed one ticked and the playing one named', async () => {
    const net = await load();
    threeSeasons(net);
    const { target } = open(SEASON[1]);
    await settle();
    const sw = switchOf(target);
    expect(sw?.textContent).toBe('Season 2');
    expect(sw?.getAttribute('aria-expanded')).toBe('false');
    expect(new URLSearchParams(net.calls.find((/** @type {any} */ c) => c.path === '/Shows/show1/Seasons').query).get('IsMissing')).toBe('false');
    sw?.click();
    m.svelte.flushSync();
    expect(sw?.getAttribute('aria-expanded')).toBe('true');
    expect(seasonRows(target)).toEqual([
      { title: 'Season 1', sub: '', checked: false },
      { title: 'Season 2', sub: 'Now playing', checked: true },
      { title: 'Season 3', sub: '', checked: false }
    ]);
    expect(rows(target).filter((r) => r.time)).toHaveLength(0);   // the episodes made room
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');   // focus on the ticked season
    // the heading again: back to the episodes, focus on the playing row
    sw?.click();
    m.svelte.flushSync();
    expect(seasonRows(target)).toHaveLength(0);
    expect(rows(target)).toHaveLength(4);
    expect(document.activeElement?.getAttribute('aria-current')).toBe('true');
  });

  it('seasons the server names itself: the playing one carries that name in the heading and the list, as the others do', async () => {
    const net = await load();
    const named = SEASONS.map((s, i) => ({ ...s, Name: ['Staffel 1', 'Staffel 2', 'Staffel 3'][i] }));
    net.on('GET', '/Shows/show1/Seasons', { Items: named, TotalRecordCount: 3 });
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target } = open(SEASON[1]);
    await settle();
    const sw = switchOf(target);
    expect(sw?.textContent).toBe('Staffel 2');
    sw?.click();
    m.svelte.flushSync();
    expect(seasonRows(target)).toEqual([
      { title: 'Staffel 1', sub: '', checked: false },
      { title: 'Staffel 2', sub: 'Now playing', checked: true },
      { title: 'Staffel 3', sub: '', checked: false }
    ]);
    // a show of one season has no switch, and its heading the name too
    net.on('GET', '/Shows/show2/Seasons', { Items: [{ ...SEASONS[1], Name: 'Buch Zwei', SeriesId: 'show2' }], TotalRecordCount: 1 });
    net.on('GET', '/Shows/show2/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const b = open(ep(1, 'Elsewhere', { Id: 'x1', SeriesId: 'show2' }));
    await settle();
    expect(switchOf(b.target)).toBeNull();
    expect(b.target.querySelector('.panel__title')?.textContent).toBe('Buch Zwei');
  });

  it('a season picked there is asked for and listed under its name; its row goes to the player; back on the playing season nothing is asked again', async () => {
    const net = await load();
    threeSeasons(net);
    const { target, onpick } = open(SEASON[1]);
    await settle();
    switchOf(target)?.click();
    m.svelte.flushSync();
    /** @type {HTMLElement} */ (target.querySelectorAll('[role="radio"]')[2]).click();
    m.svelte.flushSync();
    expect(switchOf(target)?.textContent).toBe('Season 3');
    expect(target.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading');
    expect(document.activeElement).toBe(switchOf(target));   // focus waits on the heading
    await settle();
    expect(new URLSearchParams(asked(net)[1].query).get('SeasonId')).toBe('season3');
    expect(rows(target)).toEqual([
      { title: '1 · Later 1', sub: '', time: '41m', current: false },
      { title: '2 · Later 2', sub: '', time: '42m', current: false }
    ]);
    expect(document.activeElement?.querySelector('.option__title')?.textContent).toBe('1 · Later 1');   // no playing row here: the first
    /** @type {HTMLElement} */ (target.querySelectorAll('.option')[1]).click();
    expect(onpick.mock.calls[0][0].Id).toBe('s3e2');

    // the seasons now tick Season 3 and still name the one that plays
    switchOf(target)?.click();
    m.svelte.flushSync();
    expect(seasonRows(target).map((r) => r.checked + ' ' + r.sub)).toEqual(['false ', 'false Now playing', 'true ']);
    /** @type {HTMLElement} */ (target.querySelectorAll('[role="radio"]')[1]).click();
    m.svelte.flushSync();
    expect(rows(target).find((r) => r.current)?.title).toBe('2 · Hollow Signal');
    expect(asked(net)).toHaveLength(2);
  });

  it('a season without an episode to play says so', async () => {
    const net = await load();
    threeSeasons(net, []);
    const { target } = open(SEASON[1]);
    await settle();
    switchOf(target)?.click();
    m.svelte.flushSync();
    /** @type {HTMLElement} */ (target.querySelectorAll('[role="radio"]')[2]).click();
    await settle();
    expect(target.querySelector('[role="status"]')?.textContent).toBe('No episodes yet');
    expect(switchOf(target)?.textContent).toBe('Season 3');   // the way back stays
  });
});
