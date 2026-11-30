/* A system notification for a requested title that became ready while the tab
 * was in the background: the moments the tab title says "Ready: …"
 * (urlsync.svelte.js noteReady). The first Add asks for the permission, once
 * per browser (src/lib/lookup.svelte.js addToLibrary). One notification per
 * entry, tagged with its key, so a show's further episode replaces its own. A
 * click brings the tab forward on the title's page; looking at the tab closes
 * them all, the bell carries the landings from there. */
import { R, closeSheet } from '$p/lib/router.svelte.js';
import { openItem } from '$lib/nav.svelte.js';
import { landedLine } from '$lib/landed.svelte.js';

/** @type {Map<string, Notification>} by entry key */
const shown = new Map();

/** @param {VR.LandedEntry[]} entries recorded just now, while the tab was hidden */
export function notifyReady(entries) {
  if (typeof Notification !== 'function' || Notification.permission !== 'granted') return;
  for (const e of entries) {
    /** @type {Notification} */
    let n;
    try {
      n = new Notification('Ready to watch', { body: e.type === 'tv' ? e.title + ' · ' + landedLine(e) : e.title, icon: e.poster || undefined, tag: e.key });
    } catch {
      return; // a browser that only notifies from a service worker
    }
    shown.set(e.key, n);
    n.onclose = () => {
      if (shown.get(e.key) === n) shown.delete(e.key);
    };
    n.onclick = () => {
      window.focus();
      // over the player or Login the tab just comes forward
      if (!R.modal) {
        closeSheet();
        openItem(e.id, e.jfType);
      }
      n.close();
    };
  }
}

/* The tab is looked at again. */
export function closeReady() {
  for (const n of shown.values()) n.close();
  shown.clear();
}
