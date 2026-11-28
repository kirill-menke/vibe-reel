/* Phone: starting the current episode over from a show's page.
 * While an episode is in progress the action row under Resume reads Trailer, the
 * watched action, "Restart E3" and Download (phone/src/screens/SeriesDetail.svelte
 * `actions`, the phone branch): the caption names the episode Resume would continue
 * (a bare "From start" read like restarting the show) and a tap plays it from 0.
 * Any episode in progress is also started over by a long press on its row →
 * "Play from beginning" (epMenu).
 * UI-agnostic: action captions, menu items, the PlaybackInfo the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, userData } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

const top = () => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
const captions = (page) => page.eval(`[...(${top})().querySelectorAll('button.action')].filter((b) => b.checkVisibility()).map((b) => b.textContent.trim())`);

/* the show's page with S1E3 in progress (20 min in), Resume and its rows up → the episode */
async function openShow(t) {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const e3 = ep(w, nl, 1, 3);
  assert(userData(w, 'alice', e3).PlaybackPositionTicks > 0, 'S1E3 is in progress');

  await bootPhone(t);
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + nl.Name));
  await page.waitFor(`(${top})()?.querySelector('.detail__title')?.textContent.trim() === ${JSON.stringify(nl.Name)} && [...(${top})().querySelectorAll('.episode__title')].some((x) => x.textContent.trim() === ${JSON.stringify(e3.Name)})`, { what: 'the show page with its episode rows', timeout: 10000 });
  await page.waitFor(`/^Resume/.test((${top})().querySelector('.btn--primary')?.textContent.trim() || '')`, { what: 'Resume', timeout: 10000 });
  return e3;
}

test('phone restart: under Resume the action row names the episode to start over; a tap plays it from the beginning', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const e3 = await openShow(t);
  assert.deepEqual(await captions(page), ['Trailer', 'Mark as watched', 'Restart E3', 'Download'], 'under Resume: Trailer, the watched action, the restart that names its episode, Download');

  /* the page opens with a zoom out of its tile: measure and tap once it rests.
   * A touch target of at least 44 pt, inside the page's width */
  await page.waitFor(`!document.querySelector('.zoom-art') && !(${top})().getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)`, { what: 'the page at rest', timeout: 10000 });
  const box = await page.eval(`(() => {
    const b = [...(${top})().querySelectorAll('button.action')].find((x) => x.textContent.trim() === 'Restart E3').getBoundingClientRect();
    return { w: b.width, h: b.height, left: b.left, right: b.right, vw: innerWidth };
  })()`);
  assert(box.w >= 44 && box.h >= 44, 'Restart E3 is at least 44 pt each way: ' + JSON.stringify(box));
  assert(box.left >= 0 && box.right <= box.vw, 'Restart E3 is inside the page: ' + JSON.stringify(box));

  // the fake has no transcoder: hold the segments, the player stays on its loading card
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  await tapIn(page, 'button.action', /^Restart E3$/);

  await page.waitFor(() => document.querySelector('.vr-pload--show'), { what: 'loading card', timeout: 8000 });
  const starts = () => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === e3.Id);
  await until(() => starts().length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts()[0].body.StartTimeTicks, 0, 'from the beginning, not from 20 min');
  await page.tapSel('.vr-busytop .iconbtn');
  await page.waitFor(() => !document.querySelector('.vr-pload--show'), { what: 'the player closed', timeout: 8000 });
  hold.remove();
});

test('phone restart: a long press on the episode in progress plays it from the beginning', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const e3 = await openShow(t);

  // the fake has no transcoder: hold the segments, the player stays on its loading card
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });

  /* the page still moves while it settles (zoom-in, late rows): press only once the
   * row has rested at one place for two polls and is what the finger would hit */
  const p = await page.waitFor(`(() => {
    const page = (${top})();
    if (document.querySelector('.zoom-art') || page.getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)) return null;
    const row = [...page.querySelectorAll('.episode')].find((r) => r.querySelector('.episode__title')?.textContent.trim() === ${JSON.stringify(e3.Name)});
    if (!row) return null;
    const b = row.getBoundingClientRect();
    const at = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    const was = window.__restRow;
    window.__restRow = at;
    if (!was || was.x !== at.x || was.y !== at.y) {
      row.scrollIntoView({ block: 'center' });
      return null;
    }
    return b.width && row.contains(document.elementFromPoint(at.x, at.y)) ? at : null;
  })()`, { what: 'the row of ' + e3.Name + ' at rest', interval: 150, timeout: 10000 });
  await page.press(p.x, p.y, 750);
  await page.waitFor(() => [...document.querySelectorAll('.ctx [role="menuitem"]')].some((e) => e.checkVisibility()), { what: 'the row\'s menu', timeout: 5000 });
  const items = await page.eval(() => [...document.querySelectorAll('.ctx [role="menuitem"]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim()));
  assert.deepEqual(items.slice(0, 2), ['Resume', 'Play from beginning'], 'an episode in progress offers both');
  await page.waitFor(() => [...document.querySelectorAll('.ctx__menu')].every((m) => m.getAnimations().every((a) => a.playState !== 'running')), { what: 'menu settled', timeout: 5000 });
  await tapIn(page, '.ctx [role="menuitem"]', /^Play from beginning$/, { scope: 'doc' });

  await page.waitFor(() => document.querySelector('.vr-pload--show'), { what: 'loading card', timeout: 8000 });
  const starts = () => srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === e3.Id);
  await until(() => starts().length === 1, 'PlaybackInfo for S1E3', 8000);
  assert.equal(starts()[0].body.StartTimeTicks, 0, 'from the beginning, not from 20 min');
  await page.tapSel('.vr-busytop .iconbtn');
  await page.waitFor(() => !document.querySelector('.vr-pload--show'), { what: 'the player closed', timeout: 8000 });
  hold.remove();
});
