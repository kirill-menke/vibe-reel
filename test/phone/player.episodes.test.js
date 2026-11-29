/* The phone player's Episodes list (phone/src/player/EpisodePanel.svelte and
 * its chip in Player.svelte): the season of the episode that is playing, to
 * switch episode without leaving the player. The panel asks Jellyfin for that
 * season's episodes that have a file, names the playing one and the watched
 * ones, and hands a tapped row to the player; in portrait it is a bottom
 * sheet, in landscape the narrow side panel. The player shows the chip for an
 * episode only (not a trailer, not a file still downloading or a saved copy),
 * starts the row that was tapped and only closes the list on the playing one.
 *
 * Mounted in the phone build against a fake Jellyfin (mockFetch). The phone
 * build cannot play an episode in the e2e harness, so the player's part is
 * here too. */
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
  Id: 'e' + n, Type: 'Episode', Name, IndexNumber: n, ParentIndexNumber: 2, SeriesId: 'show1', SeriesName: 'Night Line', SeasonId: 'season2', RunTimeTicks: (40 + n) * 60 * TICKS, UserData: {}, ...o
});
const SEASON = [ep(1, 'Cold Open', { UserData: { Played: true } }), ep(2, 'Hollow Signal'), ep(3, 'Last Train', { UserData: { Played: true } }), ep(4, 'Terminus')];

/** @param {boolean} portrait what the player's orientation query answers */
async function load(portrait = true) {
  // the transitions' WAAPI calls end at once (happy-dom never ends one)
  const animate = Element.prototype.animate;
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (/** @type {any[]} */ ...a) {
    const an = animate.apply(/** @type {any} */ (this), /** @type {any} */ (a));
    queueMicrotask(() => an.finish());
    return an;
  });
  vi.spyOn(window, 'matchMedia').mockImplementation((/** @type {string} */ q) => /** @type {any} */ ({
    matches: /portrait/.test(q) ? portrait : false, media: q, addEventListener() {}, removeEventListener() {}
  }));
  m = await freshImport({
    modules: {
      svelte: 'node_modules/svelte/src/index-client.js',
      Panel: 'phone/src/player/EpisodePanel.svelte',
      Player: 'phone/src/player/Player.svelte',
      player: 'src/lib/player.svelte.js'
    }
  });
  // a show of one season, unless a test says otherwise (fourSeasons)
  return mockFetch().on('GET', '/Shows/show1/Seasons', { Items: [{ Id: 'season2', Type: 'Season', Name: 'Season 2', IndexNumber: 2, SeriesId: 'show1' }], TotalRecordCount: 1 });
}

/** @param {any} Comp @param {Record<string, any>} props */
function mount(Comp, props) {
  const target = document.createElement('div');
  document.body.append(target);
  const c = m.svelte.mount(Comp, { target, props });
  comps.push(c);
  m.svelte.flushSync();
  return { target, close: () => (m.svelte.unmount(c), target.remove()) };
}
/** the panel, opened while `playing` plays */
function open(/** @type {any} */ playing, portrait = false) {
  m.player.P.item = playing;
  const onpick = vi.fn();
  const onclose = vi.fn();
  return { ...mount(m.Panel.default, { portrait, onpick, onclose }), onpick, onclose };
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
const SEASONS = [0, 1, 2, 3].map((n) => ({ Id: 'season' + n, Type: 'Season', Name: n ? 'Season ' + n : 'Season 0', IndexNumber: n, SeriesId: 'show1' }));
const THIRD = [1, 2].map((n) => ep(n, 'Later ' + n, { Id: 's3e' + n, ParentIndexNumber: 3, SeasonId: 'season3' }));
/** the show has specials and three seasons; the episodes route answers by SeasonId (season 1: nothing) */
function fourSeasons(/** @type {any} */ net) {
  net.on('GET', '/Shows/show1/Seasons', { Items: SEASONS, TotalRecordCount: 4 });
  net.on('GET', '/Shows/show1/Episodes', (/** @type {any} */ req) => {
    const id = new URLSearchParams(req.query).get('SeasonId');
    const Items = id === 'season3' ? THIRD : id === 'season2' ? SEASON : [];
    return { Items, TotalRecordCount: Items.length };
  });
}
const switchOf = (/** @type {Element} */ t) => /** @type {HTMLButtonElement | null} */ (t.querySelector('.panel__title button.epseason, .sheet__title button.epseason'));
const seasonRows = (/** @type {Element} */ t) =>
  [...t.querySelectorAll('[role="radiogroup"][aria-label="Season"] [role="radio"]')].map((o) => ({
    title: o.querySelector('.option__title')?.textContent,
    sub: o.querySelector('.option__sub')?.textContent || '',
    checked: o.getAttribute('aria-checked') === 'true'
  }));
const tap = async (/** @type {Element | null | undefined} */ el) => {
  /** @type {HTMLElement} */ (el).click();
  await settle();
};

describe('phone player: the Episodes panel', () => {
  it('landscape: the side panel lists the playing episode’s season: number · title, runtime, Now playing, Watched', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target } = open(SEASON[1]);
    expect(target.querySelector('.panel[role="dialog"]')?.getAttribute('aria-label')).toBe('Episodes');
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

  it('portrait: the same rows in a bottom sheet headed by the season; its scrim and its Close close it', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target, onclose } = open(SEASON[1], true);
    await settle();
    const sheet = /** @type {Element} */ (target.querySelector('.vr-sheethost .sheet.vr-sheet'));
    expect(sheet.querySelector('.sheet__title')?.textContent).toBe('Season 2');
    expect(rows(sheet).map((r) => r.title)).toEqual(['1 · Cold Open', '2 · Hollow Signal', '3 · Last Train', '4 · Terminus']);
    expect(target.querySelector('.panel')).toBeNull();
    /** @type {HTMLElement} */ (target.querySelector('.vr-sheetscrim')).click();
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('a tap on a row hands that episode to the player', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target, onpick } = open(SEASON[1], true);
    await settle();
    /** @type {HTMLElement} */ (target.querySelectorAll('.option')[3]).click();
    expect(onpick).toHaveBeenCalledTimes(1);
    expect(onpick.mock.calls[0][0].Id).toBe('e4');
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
    const a = open(SEASON[1], true);
    await settle();
    expect(a.target.querySelector('[role="status"]')?.textContent).toBe('Couldn’t load the episodes');
    expect(rows(a.target)).toHaveLength(0);
    a.close();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const b = open(SEASON[1], true);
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

  it('a show with one season keeps the plain heading', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { target } = open(SEASON[1]);
    await settle();
    expect(new URLSearchParams(net.calls.find((/** @type {any} */ c) => c.path === '/Shows/show1/Seasons').query).get('IsMissing')).toBe('false');
    expect(switchOf(target)).toBeNull();
    expect(target.querySelector('.panel__title')?.textContent).toBe('Season 2');
  });

  it('seasons that did not load leave the plain list of the playing season', async () => {
    const net = await load();
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    net.on('GET', '/Shows/show1/Seasons', net.status(500));
    const { target } = open(SEASON[1], true);
    await settle();
    expect(switchOf(target)).toBeNull();
    expect(target.querySelector('.sheet__title')?.textContent).toBe('Season 2');
    expect(rows(target)).toHaveLength(4);
  });

  it('landscape: with several seasons the heading is a button; it lists the seasons, and a season picked there is listed', async () => {
    const net = await load();
    fourSeasons(net);
    const { target, onpick } = open(SEASON[1]);
    await settle();
    const btn = /** @type {HTMLButtonElement} */ (switchOf(target));
    expect(btn.textContent).toBe('Season 2');
    expect(target.querySelector('.panel__title')?.textContent).toBe('Season 2');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(rows(target)).toHaveLength(4);

    await tap(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(seasonRows(target)).toEqual([
      { title: 'Specials', sub: '', checked: false },
      { title: 'Season 1', sub: '', checked: false },
      { title: 'Season 2', sub: 'Now playing', checked: true },
      { title: 'Season 3', sub: '', checked: false }
    ]);
    expect(target.querySelector('[data-component="EpisodeOption"]')).toBeNull();

    // a second tap on the heading goes back without changing anything
    await tap(btn);
    expect(seasonRows(target)).toHaveLength(0);
    expect(rows(target).find((r) => r.current)?.title).toBe('2 · Hollow Signal');
    expect(asked(net)).toHaveLength(1);

    await tap(btn);
    /** @type {HTMLElement} */ (target.querySelectorAll('[role="radio"]')[3]).click();
    m.svelte.flushSync();
    expect(btn.textContent).toBe('Season 3');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(target.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading');
    await settle();
    expect(new URLSearchParams(asked(net)[1].query).get('SeasonId')).toBe('season3');
    expect(rows(target)).toEqual([
      { title: '1 · Later 1', sub: '', time: '41m', current: false },
      { title: '2 · Later 2', sub: '', time: '42m', current: false }
    ]);
    await tap(btn);
    expect(seasonRows(target).filter((r) => r.checked).map((r) => r.title)).toEqual(['Season 3']);
    expect(seasonRows(target)[2].sub).toBe('Now playing');
    await tap(target.querySelectorAll('[role="radio"]')[3]);   // the listed one again: back to its rows, not asked again
    expect(asked(net)).toHaveLength(2);

    /** @type {HTMLElement} */ (target.querySelectorAll('[data-component="EpisodeOption"]')[1]).click();
    expect(onpick).toHaveBeenCalledTimes(1);
    expect(onpick.mock.calls[0][0].Id).toBe('s3e2');

    // back on the season that plays: its list was kept
    await tap(btn);
    await tap(target.querySelectorAll('[role="radio"]')[2]);
    expect(rows(target).find((r) => r.current)?.title).toBe('2 · Hollow Signal');
    expect(asked(net)).toHaveLength(2);
  });

  it('portrait: the sheet’s heading is the same button beside Close; the sheet keeps its height while the rows are swapped', async () => {
    const net = await load();
    fourSeasons(net);
    const { target, onclose } = open(SEASON[1], true);
    await settle();
    const sheet = /** @type {HTMLElement} */ (target.querySelector('.vr-sheethost .sheet.vr-sheet'));
    expect(sheet.getAttribute('aria-label')).toBe('Season 2');
    const btn = /** @type {HTMLButtonElement} */ (switchOf(sheet));
    expect(sheet.querySelector('.sheet__title')?.textContent).toBe('Season 2');
    const body = /** @type {HTMLElement} */ (sheet.querySelector('.sheet__body'));
    expect(body.style.minHeight).toBe('');
    Object.defineProperty(body, 'offsetHeight', { value: 208, configurable: true });
    await tap(btn);
    expect(body.style.minHeight).toBe('208px');
    expect(seasonRows(sheet).map((r) => r.title)).toEqual(['Specials', 'Season 1', 'Season 2', 'Season 3']);
    await tap(sheet.querySelectorAll('[role="radio"]')[0]);
    expect(btn.textContent).toBe('Specials');
    expect(sheet.getAttribute('aria-label')).toBe('Specials');
    /** @type {HTMLElement} */ (sheet.querySelector('.sheet__head .closebtn[aria-label="Close"]')).click();
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('a season without episodes says so; one that fails to load offers Retry, which asks for it again', async () => {
    const net = await load();
    fourSeasons(net);
    const { target } = open(SEASON[1]);
    await settle();
    const btn = switchOf(target);
    await tap(btn);
    await tap(target.querySelectorAll('[role="radio"]')[1]);
    expect(target.querySelector('[role="status"]')?.textContent).toBe('No episodes yet');
    expect(target.querySelector('.epretry')).toBeNull();

    net.on('GET', '/Shows/show1/Episodes', net.status(500), { once: true });
    await tap(btn);
    await tap(target.querySelectorAll('[role="radio"]')[3]);
    expect(target.querySelector('[role="status"]')?.textContent).toBe('Couldn’t load the episodes');
    const retry = /** @type {HTMLButtonElement} */ (target.querySelector('button.epretry'));
    expect(retry.textContent).toBe('Retry');
    retry.click();
    m.svelte.flushSync();
    expect(target.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading');
    await settle();
    expect(rows(target).map((r) => r.title)).toEqual(['1 · Later 1', '2 · Later 2']);
    expect(new URLSearchParams(asked(net)[asked(net).length - 1].query).get('SeasonId')).toBe('season3');
  });
});

describe('phone player: the Episodes chip', () => {
  /** the player, open on `playing` @param {any} playing @param {Record<string, any>} [state] more of P */
  function play(playing, state = {}) {
    const P = m.player.P;
    Object.assign(P, { item: playing, detailItem: playing, source: { Id: 'src-' + playing.Id, MediaStreams: [] }, sessionId: 'ps-1', loading: false, spinner: false, error: null, osdShown: true, ...state });
    const { target } = mount(m.Player.default, { open: true });
    const chip = (/** @type {string} */ sel) =>
      /** @type {HTMLElement | undefined} */ ([...target.querySelectorAll(sel + ' .pchip')].find((b) => b.textContent?.trim() === 'Episodes'));
    return { P, target, chip };
  }
  const started = (/** @type {any} */ net, /** @type {string} */ id) => net.calls.filter((/** @type {any} */ c) => c.method === 'POST' && c.path === '/Items/' + id + '/PlaybackInfo');

  it('portrait: the chip sits with the other chips; a tap opens the season as a sheet', async () => {
    const net = await load(true);
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { P, target, chip } = play(SEASON[1]);
    const c = /** @type {HTMLElement} */ (chip('.pport__chips'));
    expect(c).toBeTruthy();
    expect(c.tagName).toBe('BUTTON');
    c.click();
    expect(P.panel).toBe('episodes');
    await settle();
    expect(target.querySelector('.vr-sheet .sheet__title')?.textContent).toBe('Season 2');
    expect(rows(target).find((r) => r.current)?.title).toBe('2 · Hollow Signal');
  });

  it('portrait: Lock is a 44 pt button in the video’s tools, as in landscape, and not a chip', async () => {
    await load(true);
    const { target } = play(SEASON[1], { chapters: [{ Name: 'One', StartPositionTicks: 0 }] });
    expect([...target.querySelectorAll('.pport__chips .pchip')].map((b) => b.textContent?.trim())).toEqual(['Quality', 'Chapters', 'Episodes']);
    const lock = /** @type {HTMLElement} */ (target.querySelector('.pport__tools button[aria-label="Lock controls"]'));
    expect(lock.classList.contains('iconbtn')).toBe(true);   // .iconbtn is var(--tap) square
    lock.click();
    m.svelte.flushSync();
    expect(target.querySelector('.vr-player--locked')).toBeTruthy();
    expect(target.querySelector('.lockpill')?.getAttribute('aria-label')).toBe('Controls locked. Press and hold to unlock.');
    expect(target.querySelector('.pport__tools button[aria-label="Lock controls"]')?.closest('.player__controls--hidden')).toBeTruthy();
  });

  it('a trailer has no Lock in portrait', async () => {
    await load(true);
    const { target } = play(SEASON[1], { trailer: true });
    expect(target.querySelector('[aria-label="Lock controls"]')).toBeNull();
  });

  it('landscape: the chip is in the bottom row left of the spacer; a tap opens the side panel', async () => {
    const net = await load(false);
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    const { P, target, chip } = play(SEASON[1]);
    const c = /** @type {HTMLElement} */ (chip('.player__row'));
    expect(c).toBeTruthy();
    expect(c.compareDocumentPosition(/** @type {Element} */ (target.querySelector('.player__spacer'))) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    c.click();
    expect(P.panel).toBe('episodes');
    await settle();
    expect(target.querySelector('.panel.panel--narrow .panel__title')?.textContent).toBe('Season 2');
  });

  it('a tap on another row starts that episode; a tap on the playing row only closes the list', async () => {
    const net = await load(true);
    net.on('GET', '/Shows/show1/Episodes', { Items: SEASON, TotalRecordCount: 4 });
    net.on('GET', '/Items/e4', SEASON[3]);
    net.on('POST', '/Items/e4/PlaybackInfo', net.hang());
    for (const p of ['/Sessions/Playing/Stopped', '/Sessions/Playing/Progress']) net.on('POST', p, null);
    const { P, target, chip } = play(SEASON[1]);
    /** @type {HTMLElement} */ (chip('.pport__chips')).click();
    await settle();
    /** @type {HTMLElement} */ (target.querySelectorAll('.option')[1]).click();
    await settle();
    expect(P.panel).toBeNull();
    expect(P.loading).toBe(false);
    expect(net.calls.filter((/** @type {any} */ c) => /PlaybackInfo/.test(c.path))).toEqual([]);

    /** @type {HTMLElement} */ (chip('.pport__chips')).click();
    await settle();
    /** @type {HTMLElement} */ (target.querySelectorAll('.option')[3]).click();
    expect(P.panel).toBeNull();
    expect(P.loadingItem?.Id).toBe('e4');   // the loading card names the one picked
    await settle();
    await settle();
    expect(started(net, 'e4')).toHaveLength(1);
  });

  it('no chip for a movie, a trailer, or an episode that plays while downloading or from a saved copy', async () => {
    await load(true);
    const cases = [
      [{ Id: 'm1', Type: 'Movie', Name: 'Iron Tide', UserData: {} }, {}],
      [SEASON[1], { trailer: true }],
      [SEASON[1], { pending: true }],
      [ep(2, 'Hollow Signal', { SeriesId: undefined }), {}]
    ];
    for (const [playing, state] of cases) {
      const { target } = play(playing, /** @type {any} */ (state));
      expect([...target.querySelectorAll('.pchip')].map((b) => b.textContent?.trim())).not.toContain('Episodes');
      for (const c of comps.splice(0)) m.svelte.unmount(c);
      Object.assign(m.player.P, { trailer: false, pending: false });
    }
  });
});
