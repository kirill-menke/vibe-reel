/* Home's hero on the web: one still title (Home.svelte's slides). What the
 * __WEB__ branch of phone/src/lib/carousel.js's heroArt loads when. */
import { describe, it, expect, beforeEach } from 'vitest';
import { heroArt } from '../../phone/src/lib/carousel.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('carousel.js on the web', () => {
  it('heroArt loads nothing under a hidden route until it shows, then at high priority', async () => {
    const route = document.createElement('div');
    route.hidden = true;
    const h = document.createElement('section');
    const m = /** @type {any} */ (document.createElement('div'));
    m.className = 'homehero__media';
    m.dataset.i = '0';
    m.innerHTML = '<canvas class="homehero__hash"></canvas><img>';
    h.append(m);
    route.append(h);
    document.body.append(route);
    /** @type {HTMLImageElement[]} */
    const imgs = [];
    const Real = globalThis.Image;
    globalThis.Image = /** @type {any} */ (
      class extends Real {
        constructor() {
          super();
          imgs.push(this);
        }
        decode() {
          return new Promise(() => {});
        }
      }
    );
    try {
      const a = heroArt(m, { url: 'http://web.test/b.jpg', blur: null, hash: null });
      expect(imgs).toHaveLength(0);
      route.hidden = false;
      await tick();
      expect(imgs.map((x) => [x.src, x.fetchPriority])).toEqual([['http://web.test/b.jpg', 'high']]);
      a.destroy?.();
    } finally {
      globalThis.Image = Real;
    }
  });
});
