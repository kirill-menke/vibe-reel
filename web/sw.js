/* Takes the phone app's service worker off a browser that gets this build.
 *
 * Both builds live at one address, and the server picks by device. A browser
 * that was once given the phone app there keeps opening it from its service
 * worker's cache, whatever the server says. Browsers look for a new /sw.js on
 * their own; this one drops that cache, unregisters itself and reloads the
 * page, which then comes from the server. The web build never registers it. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('vibereel-shell-')) await caches.delete(k);
      await self.clients.claim(); // only a page of its own can be reloaded
      await self.registration.unregister();
      for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
    })()
  );
});
