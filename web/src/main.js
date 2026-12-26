import { mount } from 'svelte';
import { installAccessGuard } from './lib/access.js';
import '$p/styles/tokens.css';
import '$p/styles/components.css';
import '$p/styles/app.css';
import '$p/styles/home.css';
import '$p/styles/library.css';
import '$p/styles/detail.css';
import '$p/styles/player.css';
import '$p/styles/mylibrary.css';
import '$p/styles/zoom.css';
import './web.css';
// one stylesheet per owner, in cascade order (generic look first)
import './styles/look.css';
import './styles/shell.css';
import './styles/ctx.css';
import './styles/home.css';
import './styles/pages.css';
import './styles/browse.css';
import './styles/player.css';
import App from './App.svelte';
import { initLifecycle } from './lib/lifecycle.js';
import { initUrl } from './lib/urlsync.svelte.js';
import { initQuality } from './lib/net.svelte.js';
import { initSearchUrl } from './lib/searchurl.js';
import { initTileTips } from './lib/tiletips.js';
import { initCtxMenu } from './lib/ctxmenu.js';
import { initHeroMore } from './lib/heromore.js';
import { initHeroFacts } from './lib/herofacts.js';
import { initPagesA11y } from './lib/pagesa11y.js';
import { initRoving } from './lib/roving.js';
import { initConfirmTab } from './lib/confirmtab.js';
import { initNewTab } from './lib/newtab.js';

/* Cloudflare Access: an expired session turns API calls into network errors
 * — wrap fetch first, before anything can fetch (lib/access.js). */
installAccessGuard();

/* Dev only: /?devlogin signs in with the account the dev server serves from
 * the gitignored phone/.devcreds.json (web/dev/plugin.js) and reloads.
 * Tree-shaken from builds. */
if (import.meta.env.DEV && new URLSearchParams(location.search).has('devlogin')) {
  const { devLogin } = await import('$p/lib/devlogin.js');
  await devLogin();
}

initLifecycle();
initUrl(); // the stacks from the URL / history.state, before the first mount
initQuality(); // this network's streaming quality: its own pick, else Original at home / 8 Mbit/s away
initSearchUrl(); // /search?q=…
initTileTips(); // the whole title of a cut-off tile caption on hover
initCtxMenu(); // context menus: at the pointer / the ⋯, keyboard, focus return; nested-button keys
initHeroMore(); // Home's hero: the ⋯ of the title it resumes
initHeroFacts(); // …and that title's facts and synopsis
initPagesA11y(); // title pages: download state as a progressbar, initials out of names
initRoving(); // arrow keys in radio groups, tab lists and poster grids; live regions
initConfirmTab(); // Tab / Shift+Tab walk the confirm's answers as drawn (Keep, Delete) and stay inside it
initNewTab(); // Ctrl/⌘+click, middle click and Ctrl/⌘+Enter open a tile's page in a new tab

export default mount(App, { target: /** @type {HTMLElement} */ (document.getElementById('app')) });
