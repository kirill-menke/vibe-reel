/* Desktop web client: a rail's edge paddles (web/src/components/Rail.svelte,
 * web/src/web.css), the mouse's way to page a rail. A rail that goes on shows
 * its paddle before the pointer is over it, named after the rail; a click
 * pages the track and the paddle of the other edge appears.
 * Seed: Home's Recently Added Movies holds more tiles than 1280 px shows.
 * UI-agnostic: the region's label, the buttons' names, what is drawn. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

const RAIL = '[data-route="home"] section[aria-label="Recently Added Movies"]';

/* the rail's scroll buttons as drawn: name and opacity; and how far it has scrolled */
const paddles = (page) => page.eval((sel) => {
  const rail = document.querySelector(sel);
  if (!rail) return null;
  return {
    left: rail.querySelector('.rail__track, [role="presentation"]')?.scrollLeft,
    buttons: [...rail.querySelectorAll('button[aria-label^="Scroll "]')].filter((b) => b.checkVisibility()).map((b) => ({
      name: b.getAttribute('aria-label'),
      opacity: +getComputedStyle(b).opacity,
      tab: b.tabIndex
    }))
  };
}, RAIL);

test('web rail paddles: a rail that goes on shows a named paddle at rest; a click pages it and brings the other one', { app: 'web' }, async (t) => {
  const { page } = t;
  await bootWeb(t);
  await waitRoute(page, 'home');
  await page.waitFor((sel) => document.querySelector(sel + ' button[aria-label$=" right"]')?.checkVisibility(), { what: 'the rail with a paddle', timeout: 10000 }, RAIL);

  // at rest: the pointer has not been near the rail
  const rest = await paddles(page);
  t.log(JSON.stringify(rest));
  assert.deepEqual(rest.buttons.map((b) => b.name), ['Scroll Recently Added Movies right'], 'only the way that has more, named after the rail');
  assert(rest.buttons[0].opacity >= 0.5, 'the paddle is drawn without a pointer over the rail: opacity ' + rest.buttons[0].opacity);
  assert.equal(rest.buttons[0].tab, -1, 'not a Tab stop: ← → step through the tiles');
  assert.equal(rest.left, 0);

  // pointer: a click pages the track, the pointer rests on the paddle
  await clickOn(page, RAIL + ' button', /^Scroll Recently Added Movies right$/);
  await page.waitFor((sel) => document.querySelector(sel + ' button[aria-label$=" left"]')?.checkVisibility(), { what: 'the left paddle', timeout: 5000 }, RAIL);
  const paged = await paddles(page);
  t.log(JSON.stringify(paged));
  assert(paged.left > 0, 'the track moved');
  assert.equal(paged.buttons[0].name, 'Scroll Recently Added Movies left');
  await page.waitFor((sel) => +getComputedStyle(document.querySelector(sel + ' button[aria-label$=" left"]')).opacity === 1, { what: 'full paddles under the pointer', timeout: 3000 }, RAIL);
});
