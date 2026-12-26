/* The demo's entry (demo/README.md): the real phone app on a snapshot of the
 * library, with no server behind it.
 *
 *   1. the service worker (public/sw.js) takes this page, for artwork and video;
 *   2. the snapshot and the trailer index load, and become the fakes' world;
 *   3. this browser is signed in to the demo account (localStorage, as
 *      phone/src/lib/devlogin.js does it), so the app starts on Home;
 *   4. fetch() goes to the fakes (fake.js);
 *   5. the phone app's own main.js runs, unchanged.
 *
 * The page tells a parent frame `{ vibereel: 'ready' }` once Home is up, or
 * `{ vibereel: 'failed' }` if the demo can't run here (no service worker, as in
 * some private windows), so kirill.es can keep its screenshot instead. */
import { createDemoWorld, DEMO_TOKEN, DEMO_USER } from './world.js';
import { installFetch } from './fake.js';
import { initDevice } from './device.js';
import { TICKS } from '../../e2e/server/seed.mjs';

const BASE = import.meta.env.BASE_URL;
const tell = (vibereel) => window.parent !== window && window.parent.postMessage({ vibereel }, location.origin);

async function takeOver() {
  if (!('serviceWorker' in navigator)) throw new Error('This browser has no service workers here');
  const taken = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  const reg = await navigator.serviceWorker.register(BASE + 'sw.js?v=' + __DEMO_V__.sw, { scope: BASE });
  const coming = reg.installing || reg.waiting; // a first visit, or the last build's worker is still in charge
  await navigator.serviceWorker.ready;
  if (navigator.serviceWorker.controller && !coming) return;
  // the new worker claims us when it activates; after a hard reload we ask
  if (!coming) reg.active?.postMessage('claim');
  await Promise.race([taken, new Promise((_, reject) => setTimeout(() => reject(new Error('The service worker did not take the page')), 5000))]);
}

function signIn(world) {
  const server = location.origin + BASE + 'jf';
  // a fresh demo on every load: nothing this app stored on an earlier visit carries over
  for (const k of Object.keys(localStorage)) if (k.startsWith('reel.') && k !== 'reel.deviceId') localStorage.removeItem(k);
  localStorage.setItem('reel.server', server);
  localStorage.setItem('reel.medialib', location.origin + BASE + 'ml');
  localStorage.setItem('reel.token', DEMO_TOKEN);
  localStorage.setItem('reel.userId', world.user.Id);
  localStorage.setItem('reel.userName', DEMO_USER);
  localStorage.setItem('reel.accounts', JSON.stringify([{ server, userId: world.user.Id, userName: DEMO_USER, token: DEMO_TOKEN }]));
}

function hooks(world) {
  const byYoutube = new Map(Object.entries(world.media).map(([id, t]) => [t.youtube, { id, ...t }]));
  return {
    world,
    /* play()'s start position (demo/vite.config.js puts the call there): a
     * resume point on the title's timeline → the same fraction of its trailer */
    resume(id, sec) {
      const it = world.items.get(id);
      const t = world.trailerOf(it);
      if (!sec || !it?.RunTimeTicks || !t) return sec || 0;
      const s = ((sec * TICKS) / it.RunTimeTicks) * t.duration;
      return s > t.duration - 5 ? 0 : Math.floor(s);
    },
    /* the Trailer button's YouTube id → the demo's file (src/trailerstream.js) */
    trailerByYoutube(yt) {
      const t = byYoutube.get(yt);
      return t ? { url: BASE + 'media/' + t.id + '.mp4', duration: t.duration, width: t.width, height: t.height } : null;
    }
  };
}

function failed(e) {
  console.warn('[demo]', e);
  document.getElementById('app').innerHTML =
    '<p style="margin:0;padding:40vh 2rem 0;color:#c9c4b8;font:15px/1.5 system-ui,sans-serif;text-align:center">' +
    'The demo can’t run in this browser window (it needs a service worker).</p>';
  tell('failed');
}

async function boot() {
  try {
    initDevice();
    await takeOver();
    const [lib, media] = await Promise.all(['data/library.json', 'media/index.json'].map((f) => fetch(BASE + f + '?v=' + __DEMO_V__.data).then((r) => {
      if (!r.ok) throw new Error(f + ': HTTP ' + r.status);
      return r.json();
    })));
    const world = createDemoWorld(lib, media, { base: BASE });
    signIn(world);
    installFetch(world, BASE);
    /** @type {any} */ (globalThis).__vrDemo = hooks(world);
  } catch (e) {
    return failed(e);
  }
  await import('../../phone/src/main.js');
  // Home is up when its first rail has artwork in it
  const t0 = Date.now();
  const poll = setInterval(() => {
    if (document.querySelector('.app img') || Date.now() - t0 > 8000) {
      clearInterval(poll);
      tell('ready');
    }
  }, 100);
}

boot();
