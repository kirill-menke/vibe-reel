/* Desktop web client: streaming quality per network (phone/src/lib/net.svelte.js).
 * The fake's /net.json answers like the NAS ({"via":"lan"}) or like the
 * Cloudflare tunnel (srv.world.webVia = 'tunnel'). Away from home starts at
 * 8 Mbit/s, home at Original; a pick in Settings holds for the network it was
 * made on only, across reloads. UI-agnostic: the route, the radio group
 * "Streaming quality" and its checked radio, the group's foot text. */
import { test, assert } from '../lib/runner.mjs';
import { bootWeb, waitRoute, clickOn } from '../lib/web.mjs';

const GROUP = '[role="radiogroup"][aria-label="Streaming quality"]';

/* the checked option of Settings' Streaming quality, once it reads `want` */
function quality(page, want) {
  return page.waitFor((g, want) => {
    const route = [...document.querySelectorAll('[data-route][data-key]')].find((e) => e.checkVisibility());
    const on = route?.querySelector(g + ' [role="radio"][aria-checked="true"]');
    return on?.textContent.trim() === want ? route.innerText.replace(/\s+/g, ' ') : null;
  }, { what: `Streaming quality ${want}`, timeout: 8000 }, GROUP, want);
}

test('web quality: away starts at 8 Mbit/s; a pick away stays away, home keeps Original, across reloads', { app: 'web', fast: true }, async (t) => {
  const { page, srv } = t;
  srv.world.webVia = 'tunnel';
  await bootWeb(t, { path: '/settings' });
  await waitRoute(page, 'settings', { h1: 'Settings', path: '/settings' });
  let text = await quality(page, '8 Mbit/s');
  assert(/outside home: this applies away from home/.test(text), `the foot names the network: ${text}`);

  await clickOn(page, GROUP + ' [role="radio"]', /^4 Mbit\/s$/);
  await quality(page, '4 Mbit/s');

  srv.world.webVia = 'lan';
  await page.reload();
  await waitRoute(page, 'settings', { h1: 'Settings', path: '/settings' });
  text = await quality(page, 'Original');
  assert(/home network: this applies at home/.test(text), `the foot names the network: ${text}`);

  srv.world.webVia = 'tunnel';
  await page.reload();
  await waitRoute(page, 'settings', { h1: 'Settings', path: '/settings' });
  await quality(page, '4 Mbit/s');
});
