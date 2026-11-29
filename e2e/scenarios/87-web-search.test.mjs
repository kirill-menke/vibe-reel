/* Desktop web client: the Search page has one layout (Search.svelte's
 * `searching` is always on under `__WEB__`). The field heads the page and
 * the charts sit under it whether the field has the focus or not: arriving
 * from the navigation, Esc, a click into the field and Tab move nothing, and
 * a card clicked while the field has the focus opens. Scrolling the results
 * leaves the cursor in the field, so typing goes on. The results keep their
 * scroll position when an answer lands and return to their top when a
 * keystroke changes the query. The Clear button empties the field and the
 * address loses its ?q=.
 * UI-agnostic: the search input, the first chart button, their positions,
 * the button named "Clear". */
import { test, assert } from '../lib/runner.mjs';
import { sleep } from '../lib/page.mjs';
import { until } from '../lib/player.mjs';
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

test('web search: the cursor stays in the field while the results scroll, an answer leaves them where they are, and typing returns them to the top', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const lookups = () => srv.requests({ origin: 'ml', path: '/api/lookup' }).length;
  await bootWeb(t);
  await waitRoute(page, 'home');
  await openSection(page, 'Search');
  await waitRoute(page, 'search', { h1: 'Search', path: '/search' });
  await page.waitFor((sel) => document.activeElement?.matches(sel), { what: 'the field has the focus' }, FIELD);

  // the results are complete before the wheel: library matches and titles to add
  await page.chars('harbor');
  await page.waitFor(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return /Harbor Lights/.test(route?.textContent || '');
  }, { what: 'results for "harbor" from the indexers', timeout: 10000 });

  // the wheel over the results: the page scrolls by more than the phone's 24 px
  const scrolled = () => page.eval((sel) => {
    const main = document.querySelector(sel).closest('main');
    return Math.max(main.scrollTop, document.scrollingElement.scrollTop);
  }, FIELD);
  await page.s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 600, deltaX: 0, deltaY: 300 });
  await page.waitFor((sel) => {
    const main = document.querySelector(sel).closest('main');
    return Math.max(main.scrollTop, document.scrollingElement.scrollTop) > 24;
  }, { what: 'the results scrolled by more than 24 px' }, FIELD);
  await sleep(SETTLE);
  const y = await scrolled();
  assert(y > 24, 'the results scrolled: ' + y);

  const field = () => page.eval((sel) => {
    const f = document.querySelector(sel);
    const b = f.getBoundingClientRect();
    return { focus: document.activeElement === f, value: f.value, visible: b.top >= 0 && b.bottom <= innerHeight };
  }, FIELD);
  assert.deepEqual(await field(), { focus: true, value: 'harbor', visible: true }, 'the pinned field kept the cursor');

  // Enter looks the same query up again: the answer lands on a scrolled page and moves nothing
  const before = lookups();
  await webKey(page, 'Enter');
  await until(() => lookups() >= before + 2, 'a further lookup per kind after Enter', 8000);
  await sleep(SETTLE);
  assert.equal(await scrolled(), y, 'the answer left the results where they were');
  assert.deepEqual(await field(), { focus: true, value: 'harbor', visible: true }, 'Enter kept the cursor in the field');

  // the next keystroke refines the query, and a changed query starts at the top
  await page.chars(' l');
  assert.deepEqual(await field(), { focus: true, value: 'harbor l', visible: true }, 'typing reached the field');
  assert.equal(await scrolled(), 0, 'the changed query returned the results to their top');
  await page.waitFor(() => /[?&]q=harbor(\+|%20)l/.test(location.search), { what: 'the address follows the longer query', timeout: 10000 });
});

test('web search: the Clear button empties the field and takes the query out of the address', { app: 'web' }, async (t) => {
  const { page } = t;
  await bootWeb(t, { path: '/search?q=harbor' });
  await waitRoute(page, 'search', { h1: false });
  await page.waitFor((sel) => document.querySelector(sel)?.value === 'harbor', { what: 'the query from the address is in the field', timeout: 10000 }, FIELD);

  await clickOn(page, 'button', /^Clear$/);
  await page.waitFor((sel) => document.querySelector(sel)?.value === '' && location.pathname === '/search' && !location.search, { what: 'an empty field and /search without ?q=', timeout: 10000 }, FIELD);
  await page.waitFor(() => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    return [...(route?.querySelectorAll('button') || [])].some((b) => b.checkVisibility() && /IMDb Top/.test(b.textContent));
  }, { what: 'the charts are back under the field', timeout: 10000 });
});
