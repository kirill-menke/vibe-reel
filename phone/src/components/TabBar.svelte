<script>
  /* TabBar — the floating glass capsule: Home · Movies · Shows · Search.
   * Tap another tab = switch (its stack as left); the active tab = pop to root;
   * again at root = scroll to top (router.switchTab). Mounted by App.svelte,
   * which shows it only while the active tab is at its root (a pushed page
   * covers it).
   * One selection lens glides to the active item (NAV-05) with a slight
   * horizontal stretch on the way; the content switch itself stays instant,
   * as UITabBarController's. */
  import Icon from './Icon.svelte';
  import { R, switchTab } from '../lib/router.svelte.js';
  import { DUR, EASE, reducedMotion } from '../lib/safe.js';
  /** @type {{ tab: VR.TabName, label: string, icon: string }[]} */
  const ITEMS = [
    { tab: 'home', label: 'Home', icon: 'home' },
    { tab: 'movies', label: 'Movies', icon: 'movies' },
    { tab: 'shows', label: 'Shows', icon: 'shows' },
    { tab: 'search', label: 'Search', icon: 'search' }
  ];
  const idx = $derived(Math.max(0, ITEMS.findIndex((it) => it.tab === R.tab)));

  let lens = $state(/** @type {HTMLSpanElement | null} */ (null));

  let was = -1;
  $effect(() => {
    const i = idx;
    // `scale` composes with the CSS transform's glide (no fight over transform)
    if (was >= 0 && i !== was && lens && !reducedMotion())
      lens.animate([{ scale: '1 1' }, { scale: '1.12 1', offset: 0.4 }, { scale: '1 1' }], { duration: DUR.springQuick, easing: EASE.out });
    was = i;
  });
</script>

<div class="tabbar-fade"></div>
<nav class="tabbar" aria-label="Tabs">
  <span class="tabbar__lens" style="--i: {idx}" bind:this={lens} aria-hidden="true"></span>
  {#each ITEMS as it, i (it.tab)}
    <button
      type="button"
      class="tabbar__item {idx === i ? 'tabbar__item--active' : ''}"
      aria-current={R.tab === it.tab ? 'page' : undefined}
      onclick={() => switchTab(it.tab)}><Icon name={it.icon} /><span>{it.label}</span></button
    >
  {/each}
</nav>
