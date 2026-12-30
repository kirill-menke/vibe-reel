/* Takes the phone app's service worker off a browser that gets this build.
 *
 * Both builds live at one address, and the server picks by device. A browser
 * that was once given the phone app there keeps opening it from its service
 * worker's cache, whatever the server says. Browsers look for a new /sw.js on
 * their own; this one drops that cache, unregisters itself and reloads the
 * page, which then comes from the server. The web build never registers it.
 *
 * Reloads only where there was such a cache. A browser can ask for the page as a
 * phone and for this file as a computer (device emulation does): the phone app
 * registers it anew on every load, and each would reload the page again. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const shells = (await caches.keys()).filter((k) => k.startsWith('vibereel-shell-'));
      await Promise.all(shells.map((k) => caches.delete(k)));
      await self.clients.claim(); // only a page of its own can be reloaded
      await self.registration.unregister();
      if (!shells.length) return;
      for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
    })()
  );
});
