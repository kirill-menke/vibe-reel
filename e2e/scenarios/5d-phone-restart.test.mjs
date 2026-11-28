/* Phone: starting the current episode over from a show's page.
 * Under Resume the page offers Trailer, the watched action and Download only (no "From
 * start": it restarted the episode under a label that read like restarting the show).
 * The way to start an episode over is a long press on its row → "Play from
 * beginning" (phone/src/screens/SeriesDetail.svelte epMenu).
 * UI-agnostic: action captions, menu items, the PlaybackInfo the fake receives. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep, userData } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

const top = () => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);

test('phone restart: a show\'s page has no From start under Resume; a long press on the episode in progress plays it from the beginning', { app: 'phone', timeout: 60000 }, async (t) => {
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

  const captions = await page.eval(`[...(${top})().querySelectorAll('button.action')].filter((b) => b.checkVisibility()).map((b) => b.textContent.trim())`);
  assert.deepEqual(captions, ['Trailer', 'Mark as watched', 'Download'], 'under Resume: Trailer, the watched action and Download; no From start');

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
