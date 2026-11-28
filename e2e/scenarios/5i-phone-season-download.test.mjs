/* Phone: the show page's Download saves what is left to watch of the shown
 * season in one go (phone/src/lib/seasonsave.js, sheets/OfflineSheet.svelte,
 * lib/offline.svelte.js queueDownload with a list).
 * Northern Line season 1 for alice: E1 and E2 watched, E3 in progress, so the
 * set is E3–E8. The Download sheet names the set and the count, confirming
 * queues six copies with one toast, the action then leads to Downloads, which
 * lists them in episode order. The queue is asserted, not a finished copy:
 * the fake serves no HLS segments for a copy, so the first copy's
 * PlaybackInfo is left unanswered and it stays "Starting", the rest waiting.
 * UI-agnostic: the action's caption, the sheet's text, the rows' text. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn, sheetUp, topHas } from '../lib/phone.mjs';

/* the captions of the action row on the top page */
const actions = (page) => page.eval(() => {
  const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
  return [...(top?.querySelectorAll('.actions .action') || [])].map((b) => b.textContent.trim());
});

test('phone season download: Download on a show page names the unwatched episodes of the season, queues them with one toast and Downloads lists them in episode order', { app: 'phone', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const want = [3, 4, 5, 6, 7, 8].map((n) => ep(w, nl, 1, n).Name);
  await bootPhone(t);
  // room for the set at any quality (headless Chrome grants about 10 GB; six originals are more),
  // and a copy that never gets past its first request
  await page.eval(() => {
    navigator.storage.estimate = async () => ({ quota: 500e9, usage: 0 });
    const real = window.fetch;
    window.fetch = (u, o) => (/\/PlaybackInfo/.test(String(u?.url || u)) ? new Promise(() => {}) : real(u, o));
    return true;
  });
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + nl.Name));
  await page.waitFor(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return [...(top?.querySelectorAll('.actions .action') || [])].some((b) => b.textContent.trim() === 'Download');
  }, { what: 'the Download action on the show page', timeout: 10000 });
  await topHas(page, '.episode');
  const box = await page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const b = [...top.querySelectorAll('.actions .action')].find((x) => x.textContent.trim() === 'Download').getBoundingClientRect();
    return { w: b.width, h: b.height };
  });
  assert(box.w >= 44 && box.h >= 44, 'the action is a 44 pt touch target: ' + JSON.stringify(box));

  await tapIn(page, '.actions .action', /^Download$/);
  await sheetUp(page, 'Download');
  const sheet = await page.waitFor(() => {
    const s = document.querySelector('.sheethost .sheet');
    const button = s.querySelector('.btn--primary')?.textContent.replace(/\s+/g, ' ').trim() || '';
    // the total appears once every episode's size is known
    if (!/·/.test(button)) return null;
    return { title: s.querySelector('.offsheet__title')?.textContent.trim(), button, sizes: [...s.querySelectorAll('.row__value')].map((v) => v.textContent.trim()) };
  }, { what: 'the Download sheet with its total size', timeout: 10000 });
  t.log(JSON.stringify(sheet));
  assert.equal(sheet.title, nl.Name + ' · Season 1 · 6 episodes (E3–E8)', 'the sheet names the set');
  assert(/^Download 6 episodes · \S+ (MB|GB)$/.test(sheet.button), 'the button carries the count and the total: ' + sheet.button);
  assert(sheet.sizes.length === 3 && sheet.sizes.every((v) => /^~/.test(v)), 'each quality shows the total: ' + JSON.stringify(sheet.sizes));

  await tapIn(page, '.sheethost .btn--primary', /^Download 6 episodes/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'the sheet closed' });
  const toast = await page.waitFor(() => document.querySelector('.toast__text')?.textContent.trim() || null, { what: 'the toast' });
  assert.equal(toast, 'Downloading 6 episodes — keep VibeReel open until they’re done');
  const queued = await page.eval(() => JSON.parse(localStorage.getItem('reel.offline') || '[]').map((e) => ({ line: e.line, added: e.added })));
  assert.deepEqual(queued.map((e) => e.line), [3, 4, 5, 6, 7, 8].map((n) => nl.Name + ' · S1E' + n), 'six copies, queued in episode order');
  assert.equal(new Set(queued.map((e) => e.added)).size, 1, 'one batch');

  // the action now tells where the copies stand and leads to Downloads
  await page.waitFor(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return [...top.querySelectorAll('.actions .action')].some((b) => b.textContent.trim() === 'Downloading');
  }, { what: 'the action reads Downloading' });
  assert(!(await actions(page)).includes('Download'), 'Download is not offered a second time');
  await tapIn(page, '.actions .action', /^Downloading$/);
  await topHas(page, '.dl__item');
  const rows = await page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return {
      title: top.querySelector('.pagehead__title')?.textContent.trim(),
      rows: [...top.querySelectorAll('.dl__item .row__title')].map((r) => r.textContent.trim()),
      status: [...top.querySelectorAll('.dl__item .dl__status')].map((r) => r.textContent.trim().split(' ')[0])
    };
  });
  assert.equal(rows.title, 'Downloads');
  assert.deepEqual(rows.rows, want, 'Downloads lists the six episodes in episode order');
  assert.deepEqual(rows.status, ['Starting', 'Waiting', 'Waiting', 'Waiting', 'Waiting', 'Waiting'], 'one copy runs, the others wait their turn');
});
