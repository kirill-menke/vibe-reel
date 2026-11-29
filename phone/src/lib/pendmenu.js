/* The long-press menu of a pending tile (a requested title still on its way):
 * Open · Cancel download… → the action sheet confirms (ACT-01). Cancel only on
 * grabs the user may cancel (reel-api's can_cancel: an admin, or a title they
 * added). Library's grid and Home's Recently Added rails draw that tile.
 * The web's menu has "Open in new tab" under Open. */
import { openPending } from '$lib/nav.svelte.js';
import { confirmItems, cancelGroup, canCancelGroup } from '$lib/cancel.svelte.js';
import { confirmMenu } from './confirm.svelte.js';
import { newTabItem } from '../../../web/src/lib/tabintent.js';

/** @param {VR.ActivityGroup} g @returns {VR.CtxItem[]} */
export function pendingMenu(g) {
  const open = { label: 'Open', icon: 'info', action: () => openPending(g.key) };
  if (!g.mediaId || !canCancelGroup(g)) return __WEB__ ? [open, newTabItem(open.action)] : [open];
  const n = g.type === 'tv' ? g.items.length : 0;
  const what = '“' + g.title + '”' + (n ? ' (' + n + (n === 1 ? ' episode' : ' episodes') + ')' : '');
  /** @type {VR.CtxItem[]} */
  const list = [
    open,
    { sep: true },
    { label: 'Cancel download…', icon: 'x', danger: true, action: () => confirmMenu(confirmItems(what, 1, () => cancelGroup(g))) }
  ];
  if (__WEB__) list.splice(1, 0, newTabItem(open.action));
  return list;
}
