import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { licenses } from '../vite.licenses.js';
import { svelteConsts } from '../vite.svelte-consts.js';

/* VibeReel Demo — the iPhone app on a snapshot of the library, with no server
 * (demo/README.md). Built for kirill.es/projects/vibe-reel, which shows it in
 * its phone frame:
 *
 *   DEMO_DATA=… DEMO_OUT=…/kirill.es/static/vibe-reel-demo npx vite build --config demo/vite.config.js
 *
 * It is the phone build (phone/vite.config.js: its three TV-module redirects,
 * `__PHONE__` true, `__WEB__` false) plus:
 *   - the web build's inert stand-ins for what needs a real server or an
 *     installed app (offline copies, the Home snapshot, push, eviction restore)
 *     and the demo's for service-worker updates and trailer streaming;
 *   - one line in the player engine (demoResume below);
 *   - the e2e fakes, built for the browser (node:* → src/shims), behind fetch;
 *   - the snapshot, artwork and trailers from $DEMO_DATA, copied next to it.
 * It is served under BASE; nothing in it asks anything outside BASE. */

const BASE = process.env.DEMO_BASE || '/vibe-reel-demo/';
const here = path.dirname(fileURLToPath(import.meta.url)); // demo/
const repo = path.resolve(here, '..');
const tvLib = path.join(repo, 'src/lib');
const phone = path.join(repo, 'phone/src');
const web = path.join(repo, 'web/src');
const demo = path.join(here, 'src');
const DATA = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'));
const OUT = path.resolve(process.env.DEMO_OUT || path.join(here, 'dist'));

const REDIRECTS = new Map([
  // the phone build's three
  [path.join(tvLib, 'nav.svelte.js'), path.join(phone, 'lib/nav.svelte.js')],
  [path.join(tvLib, 'focus.js'), path.join(phone, 'lib/focus-shim.js')],
  [path.join(tvLib, 'lifecycle.js'), path.join(phone, 'lib/lifecycle.js')],
  // the web build's stand-ins: no offline copies, Home snapshot, push or eviction restore
  [path.join(phone, 'lib/offline.svelte.js'), path.join(web, 'stubs/offline.svelte.js')],
  [path.join(phone, 'lib/homesnap.svelte.js'), path.join(web, 'stubs/homesnap.svelte.js')],
  [path.join(phone, 'lib/push.js'), path.join(web, 'stubs/push.js')],
  [path.join(phone, 'lib/restore.svelte.js'), path.join(web, 'stubs/restore.svelte.js')],
  // the demo's: its own service worker never updates the app; trailers are files
  [path.join(phone, 'lib/swupdate.js'), path.join(demo, 'stubs/swupdate.js')],
  [path.join(tvLib, 'trailerstream.js'), path.join(demo, 'trailerstream.js')]
]);
const NAMES = /(nav\.svelte|focus|lifecycle|offline\.svelte|homesnap\.svelte|push|restore\.svelte|swupdate|trailerstream)(\.js)?$/;

const moduleRedirects = {
  name: 'demo-module-redirects',
  enforce: /** @type {const} */ ('pre'),
  /** @param {string} source @param {string | undefined} importer @param {any} options */
  async resolveId(source, importer, options) {
    if (!NAMES.test(source)) return null;
    const r = await this.resolve(source, importer, { ...options, skipSelf: true });
    if (!r) return null;
    return REDIRECTS.get(r.id.split('?')[0]) || null;
  }
};

/* The one change to the app itself: a start from a page (not a restart inside
 * the player) converts the resume point from the title's timeline to its
 * trailer's (boot.js `resume`), so "Resume at 1:11:04" of a 2 h film starts its
 * 2½-minute trailer at the same fraction. Progress reports go the other way in
 * the fake (src/routes.js). */
const ANCHOR = "  const restart = S.screen === 'player';\n";
const demoResume = {
  name: 'demo-resume',
  enforce: /** @type {const} */ ('pre'),
  /** @param {string} code @param {string} id */
  transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/lib/player.svelte.js')) return null;
    if (code.split(ANCHOR).length !== 2) this.error('demo-resume: play()’s restart line moved; update demo/vite.config.js');
    return { code: code.replace(ANCHOR, ANCHOR + '  if (!restart) resumeSec = globalThis.__vrDemo.resume(id, resumeSec);\n'), map: null };
  }
};

/* the phone build's lazy-libpgs (phone/vite.config.js; copied, as that one copies the TV's) */
const lazyLibpgs = {
  name: 'lazy-libpgs',
  /** @param {string} code @param {string} id */
  transform(code, id) {
    if (!/\/src\/vendor\/libpgs\.js(\?|$)/.test(id)) return null;
    const m = code.match(/export\s*\{\s*([\w$]+)\s+as\s+PgsRenderer\s*\};?\s*$/);
    if (!m) this.error('libpgs.js: unexpected export shape; update lazy-libpgs in demo/vite.config.js');
    return { code: 'let _pgs;export function loadPgs(){return _pgs||(_pgs=(function(){' + code.slice(0, m.index) + '\n;return ' + m[1] + '})())}', map: null };
  }
};

/* Build only: the phone's public/ brings the fonts; what only an installed
 * iPhone app reads goes again. Then the demo's service worker and data. */
const assemble = {
  name: 'demo-assemble',
  apply: /** @type {const} */ ('build'),
  closeBundle() {
    for (const p of ['sw.js', 'splash', 'icons', 'manifest.webmanifest']) rmSync(path.join(OUT, p), { recursive: true, force: true });
    cpSync(path.join(here, 'public/sw.js'), path.join(OUT, 'sw.js'));
    const need = ['library.json', 'img', 'ml', 'media/index.json'];
    const missing = need.filter((f) => !existsSync(path.join(DATA, f)));
    if (missing.length) throw new Error(`demo: ${DATA} lacks ${missing.join(', ')} — run demo/snapshot.mjs and demo/trailers.mjs first`);
    mkdirSync(path.join(OUT, 'data'), { recursive: true });
    cpSync(path.join(DATA, 'library.json'), path.join(OUT, 'data/library.json'));
    cpSync(path.join(DATA, 'img'), path.join(OUT, 'img'), { recursive: true });
    cpSync(path.join(DATA, 'ml'), path.join(OUT, 'ml'), { recursive: true });
    mkdirSync(path.join(OUT, 'media'), { recursive: true });
    for (const f of readdirSync(path.join(DATA, 'media'))) if (f.endsWith('.mp4') || f === 'index.json') cpSync(path.join(DATA, 'media', f), path.join(OUT, 'media', f));
  }
};

const shim = (n) => path.join(demo, 'shims', n);
/* The files whose names stay, by their content: kirill.es's are cached for four hours, at the edge
 * and in browsers, and a new build must not run on the last one's worker or library. */
const version = (/** @type {string} */ f) => (existsSync(f) ? createHash('md5').update(readFileSync(f)).digest('hex').slice(0, 8) : '');

export default defineConfig({
  root: here,
  base: BASE,
  // no .env files: .env.local holds the real server's address, and nothing of it may reach a public build
  envDir: false,
  publicDir: path.join(repo, 'phone/public'),
  plugins: [
    moduleRedirects,
    demoResume,
    svelteConsts({ __WEB__: false }),
    svelte({ configFile: false }),
    lazyLibpgs,
    licenses,
    assemble
  ],
  define: {
    __PHONE__: true,
    __WEB__: false,
    __DEMO_V__: JSON.stringify({ sw: version(path.join(here, 'public/sw.js')), data: version(path.join(DATA, 'library.json')) })
  },
  resolve: {
    alias: {
      $lib: tvLib,
      $p: phone,
      'node:crypto': shim('node-crypto.js'),
      'node:fs': shim('node-fs.js'),
      'node:path': shim('node-path.js'),
      'node:zlib': shim('node-zlib.js')
    }
  },
  build: {
    target: ['es2022', 'safari16'],
    outDir: OUT,
    emptyOutDir: true,
    assetsDir: 'assets',
    chunkSizeWarningLimit: 1500
  }
});
