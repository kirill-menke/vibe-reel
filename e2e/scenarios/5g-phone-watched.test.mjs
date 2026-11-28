/* Phone: the watched action under Play on a title page names what a tap does
 * while it is off (phone/src/screens/MovieDetail.svelte and SeriesDetail.svelte,
 * the action's label): "Mark as watched" with aria-pressed=false, "Watched"
 * (gold) with aria-pressed=true. A movie toggles on the tap and the server
 * follows; a show's action carries the same words. The longer caption keeps a
 * 44 pt target and the row stays inside the page.
 * UI-agnostic: the button's text, pressed state and box, the fake's user data. */
import { test, assert } from '../lib/runner.mjs';
import { series, userData } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

const top = () => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
const WORDS = /^(Mark as watched|Watched)$/;

/* the top page's watched action: { text, on, w, h, fits } */
const action = (page) => page.eval(`(() => {
  const b = [...((${top})()?.querySelectorAll('button.action[aria-pressed]') || [])].find((e) => ${WORDS}.test(e.textContent.trim()));
  if (!b) return null;
  const r = b.getBoundingClientRect();
  const bar = b.parentElement.getBoundingClientRect();
  return { text: b.textContent.trim(), on: b.getAttribute('aria-pressed') === 'true', w: r.width, h: r.height, fits: bar.left >= 0 && bar.right <= innerWidth && r.left >= bar.left && r.right <= bar.right };
})()`);
const actionIs = (page, text, on) => page.waitFor(`[...((${top})()?.querySelectorAll('button.action[aria-pressed]') || [])].some((e) => e.textContent.trim() === ${JSON.stringify(text)} && e.getAttribute('aria-pressed') === '${on}')`, { what: `the action "${text}" pressed=${on}`, timeout: 8000 });
const pageOf = (page, name) => page.waitFor(`(() => {
  const p = (${top})();
  if (!p || p.querySelector('.detail__title')?.textContent.trim() !== ${JSON.stringify(name)}) return false;
  return !document.querySelector('.zoom-art') && !p.getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
})()`, { what: 'the page of ' + name + ' at rest', timeout: 10000 });

test('phone watched: a movie\'s action reads "Mark as watched" until it is on, then "Watched"; a tap toggles it and the server follows', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const played = (m) => userData(w, 'alice', m).Played;
  const m = w.list('Movie').slice().sort((a, b) => (a.DateCreated < b.DateCreated ? 1 : -1)).slice(0, 6).find((x) => !played(x));
  assert(m, 'an unwatched movie on the first rows of the grid');

  await bootPhone(t);
  await openTab(page, 'Movies');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + m.Name));
  await pageOf(page, m.Name);
  await actionIs(page, 'Mark as watched', false);
  const off = await action(page);
  assert(off.w >= 44 && off.h >= 44, `a 44 pt target (${off.w}×${off.h})`);
  assert(off.fits, 'the row stays inside the page');

  await tapIn(page, 'button.action', /^Mark as watched$/);
  await actionIs(page, 'Watched', true);
  await until(() => played(m) === true, 'the server marks it played');

  await tapIn(page, 'button.action', /^Watched$/);
  await actionIs(page, 'Mark as watched', false);
  await until(() => played(m) === false, 'the server un-marks it');
});

test('phone watched: a show\'s action carries the same words for its state', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const pk = series(srv.world, 'Paper Kingdom');
  await bootPhone(t);
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + pk.Name));
  await pageOf(page, pk.Name);
  await actionIs(page, 'Mark as watched', false);
  const a = await action(page);
  assert(a.w >= 44 && a.h >= 44 && a.fits, `a 44 pt target inside the page (${a.w}×${a.h})`);
});
