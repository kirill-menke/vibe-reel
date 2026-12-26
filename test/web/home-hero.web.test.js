/* Home's hero on the web: one still title (Home.svelte's slides). Its ⋯
 * (web/src/lib/heromore.js); its picture: backdrop.web.test.js. */
import { describe, it, expect, beforeEach } from 'vitest';
import { syncHero, initHeroMore, HERO_MENU } from '../../web/src/lib/heromore.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('the hero’s ⋯', () => {
  /** Home's hero as the shared markup renders it */
  function hero({ cw = true, title = 'Northern Line' } = {}) {
    const page = document.createElement('main');
    page.className = 'screen home';
    page.innerHTML = `<section class="hero homehero"><div class="hero__body homehero__body"><p class="hero__eyebrow">x</p><h1 class="hero__title">${title}</h1>${
      cw ? '<div class="hero__progress"></div>' : ''
    }<div class="hero__actions"><button class="btn">Resume</button><button class="btn">Details</button></div></div></section>`;
    document.body.append(page);
    return page;
  }
  const more = (/** @type {Element} */ page) => /** @type {HTMLButtonElement | null} */ (page.querySelector('.hero__actions > .ctxmore'));

  it('a hero that resumes a title gets one after Details: named, a Tab stop, a menu button', () => {
    const page = hero();
    syncHero();
    syncHero();
    const names = [...page.querySelectorAll('.hero__actions > button')].map((b) => b.getAttribute('aria-label') || b.textContent);
    expect(names).toEqual(['Resume', 'Details', 'More actions for Northern Line']);
    const b = /** @type {HTMLButtonElement} */ (more(page));
    expect(b.tabIndex).toBe(0);
    expect(b.getAttribute('aria-haspopup')).toBe('menu');
    expect(b.getAttribute('aria-expanded')).toBe('false');
  });

  it('a newly added title has none, and it goes when the hero stops being a resume', () => {
    const fresh = hero({ cw: false });
    syncHero();
    expect(more(fresh)).toBe(null);
    fresh.remove();
    const page = hero();
    syncHero();
    expect(more(page)).toBeTruthy();
    page.querySelector('.hero__progress')?.remove();
    syncHero();
    expect(more(page)).toBe(null);
  });

  it('a click asks the page for the menu, with the button’s box', () => {
    const page = hero();
    syncHero();
    /** @type {any[]} */
    const asked = [];
    page.addEventListener(HERO_MENU, (e) => asked.push(/** @type {CustomEvent} */ (e).detail));
    const b = /** @type {HTMLButtonElement} */ (more(page));
    b.click();
    expect(asked).toHaveLength(1);
    expect(asked[0].node).toBe(b);
    expect(asked[0].rect).toEqual(b.getBoundingClientRect());
  });

  it('once started it follows the page, and a right-click on the hero’s text opens the same menu instead of the browser’s', async () => {
    initHeroMore();
    const page = hero();
    await tick();
    expect(more(page)).toBeTruthy();
    /** @type {any[]} */
    const asked = [];
    page.addEventListener(HERO_MENU, (e) => asked.push(/** @type {CustomEvent} */ (e).detail));
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 340 });
    page.querySelector('.hero__title')?.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(asked.map((d) => [d.x, d.y])).toEqual([[120, 340]]);

    // nothing to open on a newly added title: the browser's own menu
    page.remove();
    const fresh = hero({ cw: false });
    await tick();
    const e2 = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    fresh.querySelector('.hero__title')?.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(false);
  });
});
