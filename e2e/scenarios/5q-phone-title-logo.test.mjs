/* Phone: a title's logo stands in for its name where Jellyfin has one
 * (phone/src/components/TitleArt.svelte) — on Home's hero and the title pages.
 * The name stays in the heading, and nothing under the heading moves, whenever
 * the logo comes and whether it comes at all. Every list in Search shows a
 * picture of its own (phone/src/lib/chartart.js). */
import { test, assert } from '../lib/runner.mjs';
import { movie, setPosition } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn, topHas } from '../lib/phone.mjs';

const withLogo = (it) => ((it.ImageTags = { ...it.ImageTags, Logo: 'logo-' + it.Id.slice(0, 6) }), it);
const LOGO = /\/Images\/Logo$/;

/* the shown page's heading and where what follows it stands */
const heading = (page) => page.eval(() => {
  const route = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
  const h = [...route.querySelectorAll('h1')].find((e) => !e.closest('[inert]'));
  const img = h.querySelector('img');
  const box = img?.parentElement.getBoundingClientRect();
  const top = (sel) => Math.round((route.querySelector(sel)?.getBoundingClientRect().top ?? NaN) * 10) / 10;
  return {
    text: h.textContent,
    logo: img?.complete && img.naturalWidth ? { w: Math.round(box.width), h: Math.round(box.height), left: Math.round(box.left) } : null,
    nameShown: [...h.querySelectorAll('span')].at(-1).getBoundingClientRect().width > 20 && getComputedStyle([...h.querySelectorAll('span')].at(-1)).visibility === 'visible',
    meta: top('.detail__head .meta'),
    play: top('.detail__body > .btn--primary')
  };
});

/* the same place, give or take the rounding of a line's height */
const samePlace = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 0.2);

async function open(page, name) {
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + name));
  await topHas(page, '.detail__body > .btn--primary');
}
async function back(page) {
  await tapIn(page, '.iconbtn', /^Back/);
  await topHas(page, '.lib__grid');
}

test('phone title logo: a movie page shows it in place of the name; a slow or missing one leaves the name, and Play stays where it is throughout', { app: 'phone', timeout: 60000, allowErrors: [/status of 404 .*\/Images\/Logo/] }, async (t) => {
  const { page, srv } = t;
  const [plain, slow, none] = [0, 1, 2].map((i) => movie(srv.world, i));
  withLogo(slow);
  withLogo(none);
  await bootPhone(t);
  await openTab(page, 'Movies');

  await open(page, plain.Name);
  const p = await heading(page);
  assert.deepEqual([p.text, p.logo, p.nameShown], [plain.Name, null, true]);
  assert.equal(srv.requests({ origin: 'jf', path: LOGO }).length, 0, 'no logo, none asked for');
  await back(page);

  const late = srv.fault({ origin: 'jf', path: LOGO }, { delay: 3000 });
  await open(page, slow.Name);
  await page.waitFor(() => { const s = [...document.querySelectorAll('.route')].at(-1).querySelector('h1 > .titleart__text'); return s && getComputedStyle(s).visibility === 'visible'; }, { what: 'the name while the logo is on its way' });
  const before = await heading(page);
  assert.deepEqual([before.text, before.logo, before.nameShown], [slow.Name, null, true]);
  await page.waitFor(() => [...document.querySelectorAll('.route')].at(-1).querySelector('h1 img')?.naturalWidth, { what: 'the logo', timeout: 8000 });
  const after = await heading(page);
  assert.deepEqual([after.text, after.nameShown], [slow.Name, false], 'the logo stands in for the name, which stays in the heading');
  assert(after.logo.w > 30 && after.logo.h > 30 && after.logo.h <= 100, 'the logo is shown inside its box: ' + JSON.stringify(after.logo));
  assert(samePlace([after.meta, after.play], [before.meta, before.play]), 'nothing under the heading moved: ' + JSON.stringify([before, after]));
  assert(samePlace([after.meta, after.play], [p.meta, p.play]), 'and it stands where a page without a logo has it: ' + JSON.stringify([p, after]));
  late.remove();
  await back(page);

  srv.fault({ origin: 'jf', path: LOGO }, { status: 404 });
  await open(page, none.Name);
  await page.waitFor(() => { const s = [...document.querySelectorAll('.route')].at(-1).querySelector('h1 > .titleart__text'); return s && getComputedStyle(s).visibility === 'visible'; }, { what: 'the name' });
  const n = await heading(page);
  assert.deepEqual([n.text, n.logo, n.nameShown], [none.Name, null, true]);
  assert(samePlace([n.meta], [p.meta]));
});

test('phone title logo: Home’s hero wears the logo of the title it resumes, an episode its show’s', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = w.list('Series')[0];
  const ep = w.list('Episode').find((e) => e.SeriesId === show.Id);
  withLogo(show);
  for (const e of w.list('Episode')) if (e.SeriesId === show.Id) Object.assign(e, { ParentLogoItemId: show.Id, ParentLogoImageTag: show.ImageTags.Logo });
  setPosition(w, 'alice', ep, 600, { agoMs: 1000 });
  await bootPhone(t);
  await page.waitFor(() => document.querySelector('.homehero h1 img')?.naturalWidth, { what: 'the hero’s logo', timeout: 10000 });
  const h = await heading(page);
  assert.deepEqual([h.text, h.nameShown], [show.Name, false]);
  assert.deepEqual([...new Set(srv.requests({ origin: 'jf', path: LOGO }).map((r) => r.path))], [`/Items/${show.Id}/Images/Logo`]);
});

test('phone search: every list’s card shows its picture, one the app has none of fans out its posters; a genre opens on a tap', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const { charts } = srv.world.ml;
  charts['new-poll'] = { ...charts['oscars-best-picture'], key: 'new-poll', title: 'A New Poll', source: 'Critics' };
  await bootPhone(t);
  await openTab(page, 'Search');
  await topHas(page, '.catcard');
  const cards = await page.waitFor(async () => {
    const all = [...document.querySelectorAll('.catcard')].filter((e) => e.checkVisibility()).map((e) => ({ title: e.querySelector('.catcard__title').textContent, img: e.querySelector('.catcard__art > img'), fan: e.querySelectorAll('.catcard__fan .catcard__poster').length }));
    if (!all.some((c) => c.img)) return null;
    for (const c of all) if (c.img) { c.img.loading = 'eager'; await c.img.decode(); }
    return all.map((c) => ({ title: c.title, picture: c.img?.naturalWidth || 0, fan: c.fan }));
  }, { what: 'the cards', timeout: 10000 });
  const poll = cards.find((c) => c.title === 'A New Poll');
  assert(poll.picture === 0 && poll.fan > 0, 'a list without a picture: ' + JSON.stringify(poll));
  const rest = cards.filter((c) => c !== poll);
  assert(rest.length === Object.keys(charts).length - 1 && rest.every((c) => c.picture >= 400 && c.fan === 0), 'every other card: ' + JSON.stringify(rest));
  await tapIn(page, '.catcard', /^Drama/);
  await topHas(page, '.chart__grid .tile');
  assert.equal((await page.eval(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('h1')?.textContent)), 'Drama');
});
