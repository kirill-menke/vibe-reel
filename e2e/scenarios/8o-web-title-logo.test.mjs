/* Web: a title's logo stands in for its name on Home's hero and the title
 * pages (phone/src/components/TitleArt.svelte, sized for a window in
 * web/src/styles). The page's h1 still says the name, so do the tab title and
 * the hero's ⋯; the logo keeps to the text column in a narrow window. Search's
 * genre cards show their own picture. */
import { test, assert } from '../lib/runner.mjs';
import { movie, setPosition } from '../lib/world.mjs';
import { bootWeb, waitRoute } from '../lib/web.mjs';

const withLogo = (it) => ((it.ImageTags = { ...it.ImageTags, Logo: 'logo-' + it.Id.slice(0, 6) }), it);
const logoBox = (page) => page.waitFor(() => {
  const img = [...document.querySelectorAll('[data-route]')].find((e) => e.checkVisibility())?.querySelector('h1 img');
  if (!img?.naturalWidth) return null;
  const b = img.parentElement.getBoundingClientRect();
  return { w: b.width, h: b.height, left: b.left, right: b.right, top: b.top };
}, { what: 'a logo in the heading', timeout: 10000 });

test('web title logo: a movie page and Home’s hero show it, the h1 and the hero’s ⋯ still say the name; a narrow window keeps it on the page', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const m = withLogo(movie(srv.world, 0));
  setPosition(srv.world, 'alice', m, 900, { agoMs: 1000 });
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  const wide = await logoBox(page);
  assert(wide.h > 60 && wide.top > 64, 'on the page, under the navigation: ' + JSON.stringify(wide));
  assert.match(await page.eval(() => document.title), new RegExp('^' + m.Name));

  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: false });
  const narrow = await logoBox(page);
  assert(narrow.left >= 0 && narrow.right <= 360, 'inside a 360 px window: ' + JSON.stringify(narrow));
  assert.equal(await page.eval(() => document.documentElement.scrollWidth <= innerWidth), true, 'and the page does not scroll sideways');
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await page.goto(srv.urls.web + '/');
  await waitRoute(page, 'home', { h1: m.Name });
  await logoBox(page);
  await page.waitFor((name) => document.querySelector('.hero__actions > .ctxmore')?.getAttribute('aria-label') === 'More actions for ' + name, { what: 'the ⋯ names the title' }, m.Name);
});

test('web search: a genre’s card shows its picture, the other lists their posters', { app: 'web', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootWeb(t, { path: '/search' });
  await waitRoute(page, 'search');
  const cards = await page.waitFor(async () => {
    const all = [...document.querySelectorAll('.catcard')].filter((e) => e.checkVisibility());
    if (!all.length) return null;
    const out = {};
    for (const e of all) {
      const img = e.querySelector('.catcard__art > img');
      if (img) { img.loading = 'eager'; await img.decode(); }
      out[e.querySelector('.catcard__title').textContent + '|' + e.querySelector('.catcard__sub').textContent] = img ? img.naturalWidth : 0;
    }
    return out;
  }, { what: 'the cards', timeout: 10000 });
  const genres = Object.entries(cards).filter(([k]) => /\|Top 100/.test(k));
  const lists = Object.entries(cards).filter(([k]) => !/\|Top 100/.test(k));
  assert(genres.length && genres.every(([, w]) => w >= 400), 'genres: ' + JSON.stringify(genres));
  assert(lists.length && lists.every(([, w]) => w === 0), 'lists: ' + JSON.stringify(lists));
});
