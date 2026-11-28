/* Phone: Settings → Downloads lists the saved copies in sections
 * (phone/src/screens/Downloads.svelte, lib/dlgroups.js): one per show, headed
 * by its name, the episodes in watch order with "S1E3" as their second line,
 * and one "Movies"; the section saved to last is on top and the hint on how
 * to use the list stands once, under the last section.
 * The copies are seeded into the index (localStorage `reel.offline`) as
 * finished ones of the signed-in user, saved in an order that a flat
 * newest-first list would show as E3, movie, E1, other show, E2.
 * UI-agnostic: the section labels and the rows' text. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, tapIn, topHas } from '../lib/phone.mjs';

test('phone downloads: saved copies are listed per show in watch order, movies in their own section, the newest section first', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar', timeout: 10000 });
  await page.eval(() => {
    const user = localStorage.getItem('reel.userId');
    const copy = (id, o) => ({ id, user, dir: user + '.' + id, quality: 'original', state: 'done', error: null, done: 10, total: 10, bytes: 400e6, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null, ...o });
    const ep = (id, show, s, e, title, added) => copy(id, { type: 'Episode', title, line: show + ' · S' + s + 'E' + e, series: show, seriesId: 'sid-' + show, added });
    localStorage.setItem('reel.offline', JSON.stringify([
      ep('x2', 'Northern Line', 1, 2, 'Second Stop', 100),
      ep('y1', 'Harbor Lights', 2, 1, 'Low Tide', 200),
      ep('x1', 'Northern Line', 1, 1, 'First Stop', 300),
      copy('m1', { type: 'Movie', title: 'Glass Meridian', line: '1990', series: null, seriesId: null, added: 400 }),
      ep('x3', 'Northern Line', 1, 3, 'Third Stop', 500)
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

test('phone downloads: with a copy unfinished below the first screen the head says how many are downloaded', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'the tab bar', timeout: 10000 });
  await page.eval(() => {
    const user = localStorage.getItem('reel.userId');
    // twelve episodes of one season: nine finished, the tenth paused part-way, two paused before their first byte
    localStorage.setItem('reel.offline', JSON.stringify(Array.from({ length: 12 }, (_, i) => ({
      id: 'x' + i, user, dir: user + '.x' + i, quality: 'original', type: 'Episode', title: 'Stop ' + (i + 1), line: 'Northern Line · S1E' + (i + 1), series: 'Northern Line', seriesId: 'sid',
      added: 500, error: null, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null,
      ...(i < 9 ? { state: 'done', done: 10, total: 10, bytes: 400e6 } : { state: 'paused', done: i === 9 ? 4 : 0, total: i === 9 ? 10 : 0, bytes: i === 9 ? 160e6 : 0 })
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
  assert(head.subs.includes('9 of 12 downloaded'), 'the head counts the finished copies: ' + JSON.stringify(head.subs));
  assert(head.lineBottom > 0 && head.lineBottom < head.h, 'the count is on the first screen');
});
