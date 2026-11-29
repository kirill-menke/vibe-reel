/* web/src/lib/newtab.js: Ctrl/⌘+click, a middle click and Ctrl/⌘+Enter on an
 * element that opens a page open that page's URL in a new tab and leave the
 * router alone; everything else navigates as before. The menu item "Open in
 * new tab" (web/src/lib/tabintent.js) does the same for the page its tile
 * opens. */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { R, push, popToRoot, switchTab, stack } from '$p/lib/router.svelte.js';
import { openItem, openPerson, openPending } from '$p/lib/nav.svelte.js';
import { initNewTab, HOLD_MS } from '../../web/src/lib/newtab.js';
import { newTabItem } from '../../web/src/lib/tabintent.js';

/** @type {import('vitest').MockInstance} */
let open;

/** a page-opening tile as the web shows it: role=link, a nested "+" and ⋯
 * @param {() => unknown} onclick @param {string} [role] */
function tile(onclick, role = 'link') {
  const t = document.createElement('div');
  t.className = 'tile';
  t.setAttribute('role', role);
  t.tabIndex = 0;
  t.innerHTML = '<div class="tile__frame"><img alt=""><button class="tile__add" type="button"></button><button class="ctxmore" type="button"></button></div><p class="tile__title">Iron Tide</p>';
  t.addEventListener('click', onclick);
  // the Tile component's own Enter (ctxmenu.js keeps a nested control's Enter to that control)
  t.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === t && onclick());
  document.body.append(t);
  return t;
}

/** @param {Element} el @param {string} type @param {MouseEventInit} [o] */
const mouse = (el, type, o = {}) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, ...o });
  el.dispatchEvent(e);
  return e;
};
/** an ordinary press and click, as the browser sends them @param {Element} el @param {MouseEventInit} [o] */
const click = (el, o = {}) => {
  mouse(el, 'pointerdown', o);
  return mouse(el, 'click', o);
};
/** @param {Element} el */
const middle = (el) => {
  mouse(el, 'pointerdown', { button: 1 });
  const down = mouse(el, 'mousedown', { button: 1 });
  const aux = mouse(el, 'auxclick', { button: 1 });
  return { down, aux };
};
/** @param {Element} el @param {KeyboardEventInit} o */
const key = (el, o) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o });
  el.dispatchEvent(e);
  return e;
};
const depth = () => stack().length;

beforeAll(() => initNewTab());
beforeEach(() => {
  document.body.innerHTML = '';
  if (R.tab !== 'movies') switchTab('movies');
  popToRoot({ animate: false });
  open = vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => {
  vi.useRealTimers();
  // nothing armed leaks into the next test
  mouse(document.body, 'pointerdown');
});

describe('a tile that opens a page', () => {
  it('Ctrl+click opens its URL in a new tab and leaves the page where it is', () => {
    const t = tile(() => openItem('m1', 'Movie'));
    click(/** @type {Element} */ (t.querySelector('img')), { ctrlKey: true });
    expect(open).toHaveBeenCalledExactlyOnceWith('/movie/m1', '_blank', 'noopener');
    expect(depth()).toBe(1);
  });

  it('a middle click does the same, without the autoscroll press', () => {
    const t = tile(() => openItem('s1', 'Series'));
    const { down, aux } = middle(t);
    expect(down.defaultPrevented).toBe(true);
    expect(aux.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledExactlyOnceWith('/show/s1', '_blank', 'noopener');
    expect(depth()).toBe(1);
  });

  it('Ctrl+Enter on the focused tile opens one tab, not the page here as well', () => {
    const t = tile(() => openItem('m1', 'Movie'));
    const e = key(t, { key: 'Enter', ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(depth()).toBe(1);
    // held down: no tab per repeat
    key(t, { key: 'Enter', ctrlKey: true, repeat: true });
    expect(open).toHaveBeenCalledTimes(1);
    expect(depth()).toBe(1);
  });

  it('a plain click and a plain Enter still open the page here', () => {
    const t = tile(() => openItem('m1', 'Movie'));
    click(t);
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
    popToRoot({ animate: false });
    key(t, { key: 'Enter' });
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it('Shift or Alt with the click is not ours', () => {
    const t = tile(() => openItem('m1', 'Movie'));
    click(t, { ctrlKey: true, shiftKey: true });
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it('on a Mac the modifier is ⌘; Ctrl+click is the context-menu gesture there', () => {
    const was = Object.getOwnPropertyDescriptor(navigator, 'platform');
    Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'MacIntel' });
    try {
      const t = tile(() => openItem('m1', 'Movie'));
      click(t, { ctrlKey: true });
      expect(open).not.toHaveBeenCalled();
      popToRoot({ animate: false });
      click(t, { metaKey: true });
      expect(open).toHaveBeenCalledExactlyOnceWith('/movie/m1', '_blank', 'noopener');
      expect(depth()).toBe(1);
    } finally {
      if (was) Object.defineProperty(navigator, 'platform', was);
      else delete (/** @type {any} */ (navigator).platform);
    }
  });

  it('a title that is looked up first still goes to the new tab', async () => {
    const t = tile(async () => {
      await new Promise((r) => setTimeout(r, 20));
      push('lookup', { item: { id: '900002', type: 'movie', title: 'Iron Tide', year: 2023 } });
    });
    click(t, { ctrlKey: true });
    // Ctrl is still held while the answer is on its way
    key(document.body, { key: 'Control', ctrlKey: true, repeat: true });
    await new Promise((r) => setTimeout(r, 40));
    expect(open).toHaveBeenCalledExactlyOnceWith('/lookup/movie/900002?t=Iron+Tide&y=2023', '_blank', 'noopener');
    expect(depth()).toBe(1);
  });
});

describe('the intent ends', () => {
  it('with the next press: a lookup that answers after it opens here', async () => {
    const t = tile(async () => {
      await new Promise((r) => setTimeout(r, 20));
      openItem('m1', 'Movie');
    });
    click(t, { ctrlKey: true });
    mouse(document.body, 'pointerdown');
    await new Promise((r) => setTimeout(r, 40));
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it('with the next key', () => {
    const t = tile(() => {});
    click(t, { ctrlKey: true });
    key(document.body, { key: 'ArrowRight' });
    openItem('m1', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it('with Back or Forward', () => {
    const t = tile(() => {});
    click(t, { ctrlKey: true });
    window.dispatchEvent(new PopStateEvent('popstate'));
    openItem('m1', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it(`after ${HOLD_MS / 1000} s`, () => {
    vi.useFakeTimers();
    const t = tile(() => {});
    click(t, { ctrlKey: true });
    vi.advanceTimersByTime(HOLD_MS - 1);
    openItem('m1', 'Movie');
    expect(open).toHaveBeenCalledTimes(1);
    click(t, { ctrlKey: true });
    vi.advanceTimersByTime(HOLD_MS);
    openItem('m2', 'Movie');
    expect(open).toHaveBeenCalledTimes(1);
    expect(depth()).toBe(2);
  });

  it('with the tab it opened: the next page opens here', () => {
    const t = tile(() => openItem('m1', 'Movie'));
    click(t, { ctrlKey: true });
    openItem('m2', 'Movie');
    expect(open).toHaveBeenCalledTimes(1);
    expect(depth()).toBe(2);
  });
});

describe('what is left alone', () => {
  it('a control inside the tile: the quick-add and the ⋯ keep their own click', () => {
    const t = tile(() => openItem('m1', 'Movie'));
    for (const sel of ['.tile__add', '.ctxmore']) {
      const b = /** @type {HTMLElement} */ (t.querySelector(sel));
      b.addEventListener('click', (e) => e.stopPropagation());
      click(b, { ctrlKey: true });
      const { down, aux } = middle(b);
      expect(down.defaultPrevented).toBe(false);
      expect(aux.defaultPrevented).toBe(false);
      expect(key(b, { key: 'Enter', ctrlKey: true }).defaultPrevented).toBe(false);
    }
    openItem('m2', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it('a Continue Watching tile (role=button) plays on any click', () => {
    const play = vi.fn();
    const t = tile(play, 'button');
    click(t, { ctrlKey: true });
    expect(middle(t).aux.defaultPrevented).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    openItem('m1', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });
});

describe('the other elements that open a page', () => {
  it('a cast member, a chart card, an episode\'s show link and the Home hero\'s Details', () => {
    const hero = document.createElement('div');
    hero.className = 'homehero';
    hero.innerHTML = '<div class="hero__actions"></div>';
    document.body.append(hero);
    /** @type {[string, () => unknown, string][]} */
    const cases = [
      ['cast', () => openPerson('p1', 'Ada Vale'), '/person/p1'],
      ['catcard', () => push('chart', { key: 'top-movie', title: 'Top 250 Movies' }), '/search/chart/top-movie?t=Top%20250%20Movies'],
      ['detail__series', () => openItem('s1', 'Series'), '/show/s1'],
      ['btn btn--glass', () => openItem('s2', 'Series'), '/show/s2']
    ];
    for (const [cls, onclick, url] of cases) {
      const b = document.createElement('button');
      b.className = cls;
      b.innerHTML = '<span>label</span>';
      b.addEventListener('click', onclick);
      (cls === 'btn btn--glass' ? /** @type {Element} */ (hero.firstElementChild) : document.body).append(b);
      click(/** @type {Element} */ (b.firstElementChild), { ctrlKey: true });
      middle(b);
      key(b, { key: 'Enter', ctrlKey: true });
      expect(open.mock.calls).toEqual([[url, '_blank', 'noopener'], [url, '_blank', 'noopener'], [url, '_blank', 'noopener']]);
      expect(depth()).toBe(1);
      open.mockClear();
    }
  });

  it('the Home hero\'s Play button and a glass button elsewhere are not links', () => {
    const hero = document.createElement('div');
    hero.className = 'homehero';
    hero.innerHTML = '<div class="hero__actions"><button class="btn btn--primary"></button></div><button class="btn btn--glass"></button>';
    document.body.append(hero);
    for (const b of hero.querySelectorAll('button')) {
      click(b, { ctrlKey: true });
      expect(middle(b).aux.defaultPrevented).toBe(false);
    }
    openItem('m1', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });
});

describe('the menu item "Open in new tab"', () => {
  it('opens the page its tile opens in a new tab, and the router stays', () => {
    const item = newTabItem(() => openItem('m1', 'Movie'));
    expect(item.label).toBe('Open in new tab');
    item.action?.();
    expect(open).toHaveBeenCalledExactlyOnceWith('/movie/m1', '_blank', 'noopener');
    expect(depth()).toBe(1);
  });

  it('a title still on its way: its status page', () => {
    newTabItem(() => openPending('movie:900001')).action?.();
    expect(open).toHaveBeenCalledExactlyOnceWith('/pending/' + encodeURIComponent('movie:900001'), '_blank', 'noopener');
    expect(depth()).toBe(1);
  });

  it('an open that pushes nothing leaves nothing armed: the next page opens here', () => {
    newTabItem(() => {}).action?.();
    openItem('m1', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });

  it('an open that throws leaves nothing armed either', () => {
    expect(() =>
      newTabItem(() => {
        throw new Error('gone');
      }).action?.()
    ).toThrow('gone');
    openItem('m1', 'Movie');
    expect(open).not.toHaveBeenCalled();
    expect(depth()).toBe(2);
  });
});
