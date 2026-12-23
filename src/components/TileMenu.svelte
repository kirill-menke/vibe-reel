<script>
  /* The hold-OK menu of a library tile (tilemenu.svelte.js), beside its poster.
   * An .lvmenu like the tab row's dropdowns, but mounted next to the screens
   * rather than inside one: the rails and grids clip what they hold. */
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import { S } from '../lib/nav.svelte.js';
  import { TM, pressRow, closeTileMenu, dropTileMenu } from '../lib/tilemenu.svelte.js';

  const W = 470;      // #tile-menu's width in style.css
  const GAP = 26;     // clear of the tile's focus ring
  const EDGE = 48;    // from the screen's edges
  const ROW = 56;     // one .opt row: room kept for a Trailer row still to come

  let el = $state(/** @type {HTMLDivElement | null} */ (null));
  let left = $state(0);
  let top = $state(0);

  /* Beside the poster, right of it where that fits, from its top edge down. */
  $effect(() => {
    const m = TM.open;
    if (!m || !el) return;
    const room = m.more && !m.rows.some((r) => r.id === 'trailer') ? ROW : 0;
    left = m.at.right + GAP + W <= window.innerWidth - EDGE ? m.at.right + GAP : m.at.left - GAP - W;
    top = Math.max(EDGE, Math.min(m.at.top, window.innerHeight - EDGE - el.offsetHeight - room));
  });

  /* A screen that changes under it (sign-in lost, the app sent away mid-press)
   * takes the menu with it. */
  $effect(() => {
    void S.epoch;
    void S.screen;
    void S.search;
    untrack(dropTileMenu);
  });
</script>

{#if TM.open}
  {@const m = TM.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="tmscrim" onclick={closeTileMenu}></div>
  <div id="tile-menu" class="lvmenu" role="menu" aria-label={m.title} bind:this={el} style:left="{left}px" style:top="{top}px">
    <div class="tmhead">
      <div class="tmt">{m.title}</div>
      {#if m.sub}<div class="tms">{m.sub}</div>{/if}
    </div>
    {#each m.rows as r (r.id)}
      <button
        class="opt focus tmrow"
        class:armed={m.armed === r.id}
        role="menuitem"
        data-focus="tm-{r.id}"
        onclick={() => pressRow(r)}
        onblur={() => (m.armed = null)}
        ><Icon name={r.icon} /><span>{m.armed === r.id ? 'Press OK again to confirm' : r.label}</span></button
      >
    {/each}
  </div>
{/if}
