/* Phone: Settings → Downloads lists the saved copies in sections
 * (phone/src/screens/Downloads.svelte, lib/dlgroups.js): one per show, headed
 * by its name, the episodes in watch order with "S1E3" as their second line,
 * and one "Movies"; the section saved to last is on top and the hint on how
 * to use the list stands once, under the last section.
 * The copies are seeded into the index (localStorage `reel.offline`) as
 * finished ones of the signed-in user, saved in an order that a flat
 * newest-first list would show as E3, movie, E1, other show, E2. Their ids
 * have an item id's shape (the page asks Jellyfin about them by id) and are
 * not in the fake's library.
 * UI-agnostic: the section labels and the rows' text. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, tapIn, topHas } from '../lib/phone.mjs';

test('phone downloads: saved copies are listed per show in watch order, movies in their own section, the newest section first', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar', timeout: 10000 });
  await page.eval(() => {
    const user = localStorage.getItem('reel.userId');
    const copy = (n, o) => ({ id: String(n).padStart(32, '0'), user, dir: user + '.' + n, quality: 'original', state: 'done', error: null, done: 10, total: 10, bytes: 400e6, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null, ...o });
    const ep = (id, show, s, e, title, added) => copy(id, { type: 'Episode', title, line: show + ' · S' + s + 'E' + e, series: show, seriesId: 'sid-' + show, added });
    localStorage.setItem('reel.offline', JSON.stringify([
      ep(12, 'Northern Line', 1, 2, 'Second Stop', 100),
      ep(21, 'Harbor Lights', 2, 1, 'Low Tide', 200),
      ep(11, 'Northern Line', 1, 1, 'First Stop', 300),
      copy(31, { type: 'Movie', title: 'Glass Meridian', line: '1990', series: null, seriesId: null, added: 400 }),
      ep(13, 'Northern Line', 1, 3, 'Third Stop', 500)
    ]));
    return true;
  });
  await page.reload();
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar after the restart', timeout: 10000 });

  await page.tapSel('.avatarbtn');
  await page.waitFor(() => !!document.querySelector('.sheethost .sheet') && document.querySelector('.sheethost .sheet').getAnimations().every((a) => a.playState !== 'running'), { what: 'Accounts sheet' });
  await tapIn(page, '.sheethost button', /^Settings/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'Accounts sheet closed' });
  await topHas(page, '[aria-label="Streaming quality"]');
  await tapIn(page, 'button.row', /^Downloads/);
  await topHas(page, '.dl__item');
  const list = await page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return {
      sections: [...top.querySelectorAll('.group__label')].map((l) => {
        const rows = [...l.parentElement.querySelectorAll('.dl__item')];
        return { label: l.textContent.trim(), rows: rows.map((r) => r.querySelector('.row__title').textContent.trim() + ' / ' + r.querySelector('.row__sub').textContent.trim().split(/\s{2,}|\n/)[0]) };
      }),
      feet: [...top.querySelectorAll('.group__foot')].map((f) => f.textContent.trim()),
      footAfterLast: !!top.querySelector('.group__foot') && !!(top.querySelector('.group__foot').compareDocumentPosition([...top.querySelectorAll('.dl__item')].at(-1)) & Node.DOCUMENT_POSITION_PRECEDING),
      rowHeights: [...top.querySelectorAll('.dl__item .row')].map((r) => r.getBoundingClientRect().height),
      subs: [...top.querySelectorAll('.pagehead__sub')].map((p) => p.textContent.trim().replace(/\s+/g, ' '))
    };
  });
  t.log(JSON.stringify(list));
  assert.deepEqual(list.sections.map((s) => s.label), ['Northern Line', 'Movies', 'Harbor Lights'], 'one section per show and one for movies, the newest first');
  assert.deepEqual(list.sections[0].rows.map((r) => r.split(' / ')[0]), ['First Stop', 'Second Stop', 'Third Stop'], 'episodes in watch order');
  assert(list.sections[0].rows.every((r, i) => r.split(' / ')[1].startsWith('S1E' + (i + 1)) && !/Northern Line/.test(r)), 'an episode row says S1E3, the show is in the heading: ' + JSON.stringify(list.sections[0].rows));
  assert(list.sections[1].rows.length === 1 && list.sections[1].rows[0].startsWith('Glass Meridian / 1990'), 'the movie keeps its year: ' + JSON.stringify(list.sections[1].rows));
  assert(list.feet.length === 1 && /^Tap to play/.test(list.feet[0]) && list.footAfterLast, 'the hint stands once, under the last section');
  assert(list.rowHeights.length === 5 && list.rowHeights.every((h) => h >= 44), 'each row is a 44 pt touch target: ' + JSON.stringify(list.rowHeights));
  assert(list.subs.length === 1 && !/downloaded/.test(list.subs[0]), 'with every copy finished the head has only the space line: ' + JSON.stringify(list.subs));
});

test('phone downloads: with a copy unfinished below the first screen the head says how many are downloaded and how many are paused or failed', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar', timeout: 10000 });
  await page.eval(() => {
    const user = localStorage.getItem('reel.userId');
    // twelve episodes of one season: nine finished, the tenth paused part-way, the eleventh paused before its first byte, the last failed
    localStorage.setItem('reel.offline', JSON.stringify(Array.from({ length: 12 }, (_, i) => ({
      id: String(i).padStart(32, '0'), user, dir: user + '.x' + i, quality: 'original', type: 'Episode', title: 'Stop ' + (i + 1), line: 'Northern Line · S1E' + (i + 1), series: 'Northern Line', seriesId: 'sid',
      added: 500, error: null, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null,
      ...(i < 9 ? { state: 'done', done: 10, total: 10, bytes: 400e6 } : i === 11 ? { state: 'error', error: 'This video can’t be saved', done: 0, total: 0, bytes: 0 } : { state: 'paused', done: i === 9 ? 4 : 0, total: i === 9 ? 10 : 0, bytes: i === 9 ? 160e6 : 0 })
    }))));
    return true;
  });
  await page.reload();
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar after the restart', timeout: 10000 });

  await page.tapSel('.avatarbtn');
  await page.waitFor(() => !!document.querySelector('.sheethost .sheet') && document.querySelector('.sheethost .sheet').getAnimations().every((a) => a.playState !== 'running'), { what: 'Accounts sheet' });
  await tapIn(page, '.sheethost button', /^Settings/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'Accounts sheet closed' });
  await topHas(page, '[aria-label="Streaming quality"]');
  await tapIn(page, 'button.row', /^Downloads/);
  await topHas(page, '.dl__item');
  const head = await page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const row = [...top.querySelectorAll('.dl__item')].find((r) => /Paused/.test(r.textContent));
    const line = [...top.querySelectorAll('.pagehead__sub')].find((p) => /downloaded/.test(p.textContent));
    return { subs: [...top.querySelectorAll('.pagehead__sub')].map((p) => p.textContent.trim().replace(/\s+/g, ' ')), lineBottom: line ? line.getBoundingClientRect().bottom : -1, rowTop: row ? row.getBoundingClientRect().top : -1, h: innerHeight };
  });
  t.log(JSON.stringify(head));
  assert(head.rowTop > head.h, 'the first unfinished row is below the first screen: ' + JSON.stringify(head));
  assert(head.subs.includes('9 of 12 downloaded · 2 paused · 1 failed'), 'the head counts the finished copies and names the ones that wait for a tap: ' + JSON.stringify(head.subs));
  assert(head.lineBottom > 0 && head.lineBottom < head.h, 'the count is on the first screen');
});

/* Watched copies say so and leave in one confirmed step. First Stop and Low
 * Tide are watched, Second Stop was begun again (it says how far and stays),
 * the movie was not watched. The seeded ids are not in the fake's library, so
 * the server's answer (GET /Items?Ids=) leaves the seeded marks as they are. */
test('phone downloads: watched copies are marked, and Delete watched removes them after one confirmation', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar', timeout: 10000 });
  await page.eval(() => {
    const user = localStorage.getItem('reel.userId');
    const copy = (n, o) => ({ id: String(n).padStart(32, '0'), user, dir: user + '.' + n, quality: 'original', state: 'done', error: null, done: 10, total: 10, bytes: 400e6, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null, ...o });
    const ep = (id, show, s, e, title, o) => copy(id, { type: 'Episode', title, line: show + ' · S' + s + 'E' + e, series: show, seriesId: 'sid-' + show, added: 300, ...o });
    localStorage.setItem('reel.offline', JSON.stringify([
      ep(11, 'Northern Line', 1, 1, 'First Stop', { played: true }),
      ep(12, 'Northern Line', 1, 2, 'Second Stop', { played: true, pos: 600 }),
      ep(21, 'Harbor Lights', 2, 1, 'Low Tide', { played: true, added: 200 }),
      copy(31, { type: 'Movie', title: 'Glass Meridian', line: '1990', series: null, seriesId: null, added: 100 })
    ]));
    return true;
  });
  await page.reload();
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar after the restart', timeout: 10000 });

  await page.tapSel('.avatarbtn');
  await page.waitFor(() => !!document.querySelector('.sheethost .sheet') && document.querySelector('.sheethost .sheet').getAnimations().every((a) => a.playState !== 'running'), { what: 'Accounts sheet' });
  await tapIn(page, '.sheethost button', /^Settings/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'Accounts sheet closed' });
  await topHas(page, '[aria-label="Streaming quality"]');
  await tapIn(page, 'button.row', /^Downloads/);
  await topHas(page, '.dl__item');
  const read = () => page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const action = [...top.querySelectorAll('button.row')].find((r) => /^Delete watched/.test(r.textContent.trim()));
    const first = top.querySelector('.dl__item');
    return {
      rows: [...top.querySelectorAll('.dl__item')].map((r) => r.querySelector('.row__title').textContent.trim() + ' / ' + r.querySelector('.dl__status').textContent.trim()),
      action: action ? { value: action.querySelector('.row__value').textContent.trim(), h: action.getBoundingClientRect().height, above: !!(action.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING), top: action.getBoundingClientRect().top, vh: innerHeight } : null
    };
  });
  const before = await read();
  t.log(JSON.stringify(before));
  const size = '381 MB';   // 400e6 bytes in the page's units
  assert.deepEqual(before.rows, ['First Stop / ' + size + ' · Watched', 'Second Stop / ' + size + ' · watched to 10 min', 'Low Tide / ' + size + ' · Watched', 'Glass Meridian / ' + size], 'a watched copy says Watched, one begun again says how far, an unwatched one only its size');
  assert(before.action, 'the row Delete watched is there');
  assert.equal(before.action.value, '2 · 763 MB', 'it counts the watched copies and their size');
  assert(before.action.h >= 44 && before.action.above && before.action.top < before.action.vh, 'a 44 pt row above the sections, on the first screen: ' + JSON.stringify(before.action));

  await tapIn(page, 'button.row', /^Delete watched/);
  await page.waitFor(() => !!document.querySelector('.actsheet:not([inert]) .actsheet__msg'), { what: 'the action sheet' });
  const sheet = await page.eval(() => document.querySelector('.actsheet:not([inert]) .actsheet__box').textContent.trim().replace(/\s+/g, ' '));
  assert(/2 watched downloads are removed from this iPhone \(763 MB\)\. Watching them again needs the server\./.test(sheet) && /Delete 2 Downloads/.test(sheet) && /Cancel/.test(sheet), 'the sheet names the number and the size: ' + sheet);
  // Cancel keeps everything
  await tapIn(page, '.actsheet:not([inert]) .actsheet__btn', /^Cancel$/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.actsheet:not([inert])'), { what: 'the action sheet closed' });
  assert.equal((await read()).rows.length, 4, 'Cancel deletes nothing');

  await tapIn(page, 'button.row', /^Delete watched/);
  await page.waitFor(() => !!document.querySelector('.actsheet:not([inert]) .actsheet__msg'), { what: 'the action sheet again' });
  await tapIn(page, '.actsheet:not([inert]) .actsheet__btn', /^Delete 2 Downloads$/, { scope: 'doc' });
  await page.waitFor(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelectorAll('.dl__item').length === 2, { what: 'two rows left' });
  const after = await read();
  t.log(JSON.stringify(after));
  assert.deepEqual(after.rows, ['Second Stop / ' + size + ' · watched to 10 min', 'Glass Meridian / ' + size], 'the two watched copies are gone, the others stay');
  assert.equal(after.action, null, 'the action leaves with the last watched copy');
  const kept = await page.eval(() => JSON.parse(localStorage.getItem('reel.offline')).map((e) => e.title));
  assert.deepEqual(kept, ['Second Stop', 'Glass Meridian'], 'and they are out of the index');
});

test('phone downloads: with one watched copy the row and the action sheet speak of one', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar', timeout: 10000 });
  await page.eval(() => {
    const user = localStorage.getItem('reel.userId');
    const copy = (n, o) => ({ id: String(n).padStart(32, '0'), user, dir: user + '.' + n, quality: 'original', state: 'done', error: null, done: 10, total: 10, bytes: 400e6, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null, type: 'Movie', series: null, seriesId: null, ...o });
    localStorage.setItem('reel.offline', JSON.stringify([
      copy(31, { title: 'Glass Meridian', line: '1990', added: 200, played: true }),
      copy(32, { title: 'Paper Lanterns', line: '2019', added: 100 })
    ]));
    return true;
  });
  await page.reload();
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar after the restart', timeout: 10000 });

  await page.tapSel('.avatarbtn');
  await page.waitFor(() => !!document.querySelector('.sheethost .sheet') && document.querySelector('.sheethost .sheet').getAnimations().every((a) => a.playState !== 'running'), { what: 'Accounts sheet' });
  await tapIn(page, '.sheethost button', /^Settings/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'Accounts sheet closed' });
  await topHas(page, '[aria-label="Streaming quality"]');
  await tapIn(page, 'button.row', /^Downloads/);
  await topHas(page, '.dl__item');
  const value = await page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const action = [...top.querySelectorAll('button.row')].find((r) => /^Delete watched/.test(r.textContent.trim()));
    return action ? action.querySelector('.row__value').textContent.trim() : null;
  });
  assert.equal(value, '1 · 381 MB', 'the row counts the one watched copy');

  await tapIn(page, 'button.row', /^Delete watched/);
  await page.waitFor(() => !!document.querySelector('.actsheet:not([inert]) .actsheet__msg'), { what: 'the action sheet' });
  const sheet = await page.eval(() => ({
    msg: document.querySelector('.actsheet:not([inert]) .actsheet__msg').textContent.trim().replace(/\s+/g, ' '),
    buttons: [...document.querySelectorAll('.actsheet:not([inert]) .actsheet__btn')].map((b) => b.textContent.trim())
  }));
  t.log(JSON.stringify(sheet));
  assert.equal(sheet.msg, '1 watched download is removed from this iPhone (381 MB). Watching it again needs the server.');
  assert.deepEqual(sheet.buttons, ['Delete Download', 'Cancel']);
  await tapIn(page, '.actsheet:not([inert]) .actsheet__btn', /^Delete Download$/, { scope: 'doc' });
  await page.waitFor(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelectorAll('.dl__item').length === 1, { what: 'one row left' });
  const kept = await page.eval(() => JSON.parse(localStorage.getItem('reel.offline')).map((e) => e.title));
  assert.deepEqual(kept, ['Paper Lanterns'], 'the watched copy is out of the index, the other stays');
});
