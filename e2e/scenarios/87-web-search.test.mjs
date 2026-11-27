/* Desktop web client: the Search page has one layout (Search.svelte's
 * `searching` is always on under `__WEB__`). The field heads the page and
 * the charts sit under it whether the field has the focus or not: arriving
 * from the navigation, Esc, a click into the field and Tab move nothing, and
 * a card clicked while the field has the focus opens.
 * UI-agnostic: the search input, the first chart button, their positions. */
import { test, assert } from '../lib/runner.mjs';
import { sleep } from '../lib/page.mjs';
import { bootWeb, waitRoute, openSection, clickOn, webKey } from '../lib/web.mjs';

const FIELD = 'input[type="search"]';
/* longer than the phone's search-mode animation (420 ms) */
const SETTLE = 500;

/* where the field and the first chart card are, and what has the focus */
const layout = (page) => page.eval((sel) => {
  const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
  const field = route?.querySelector(sel);
  const card = [...(route?.querySelectorAll('button') || [])].find((b) => b.checkVisibility() && /IMDb Top/.test(b.textContent));
  if (!field || !card) return null;
  const a = document.activeElement;
  return {
    field: Math.round(field.getBoundingClientRect().top),
    card: Math.round(card.getBoundingClientRect().top),
    focus: a === field ? 'field' : a === card ? 'card' : a?.tagName.toLowerCase() || null
  };
}, FIELD);

test('web search: the field and the charts stay where they are when the field takes or loses focus', { app: 'web' }, async (t) => {
  const { page } = t;
  await bootWeb(t);
  await waitRoute(page, 'home');
  await openSection(page, 'Search');
  await waitRoute(page, 'search', { h1: 'Search', path: '/search' });

  // arriving from the navigation puts the cursor in the field
  const at = await page.waitFor((sel) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const card = [...(route?.querySelectorAll('button') || [])].find((b) => b.checkVisibility() && /IMDb Top/.test(b.textContent));
    return card && document.activeElement?.matches(sel);
  }, { what: 'the charts are up and the field has the focus', timeout: 10000 }, FIELD).then(() => layout(page));
  assert.equal(at.focus, 'field');
  assert(at.field < at.card, 'the charts sit under the field: ' + JSON.stringify(at));
  await sleep(SETTLE);
  assert.deepEqual(await layout(page), at, 'nothing moved after arriving');

  // Esc on the empty field: the focus leaves, the page stays
  await webKey(page, 'Escape');
  await sleep(SETTLE);
  assert.deepEqual(await layout(page), { ...at, focus: 'main' }, 'Esc moved the focus to the page and nothing else');

  // a click into the field
  await clickOn(page, FIELD);
  await sleep(SETTLE);
  assert.deepEqual(await layout(page), at, 'a click into the field moved nothing');

  // Tab: on to the first chart
  await webKey(page, 'Tab');
  await sleep(SETTLE);
  assert.deepEqual(await layout(page), { ...at, focus: 'card' }, 'Tab reached the first chart and moved nothing');

  // a click on a card's upper edge while the field has the focus opens that chart
  await clickOn(page, FIELD);
  assert.equal((await layout(page)).focus, 'field');
  const edge = await page.eval(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const b = [...route.querySelectorAll('button')].find((x) => x.checkVisibility() && /IMDb Top/.test(x.textContent)).getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + 4 };
  });
  await page.click(edge.x, edge.y);
  await waitRoute(page, 'chart', { h1: /Top/, path: /^\/search\/chart\// });
});
