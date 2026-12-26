<script>
  /* TabBar — the floating glass capsule: Home · Movies · Shows · Search.
   * Tap another tab = switch (its stack as left); the active tab = pop to root;
   * again at root = scroll to top (router.switchTab). Mounted by App.svelte,
   * which shows it only while the active tab is at its root (a pushed page
   * covers it).
   * One selection lens glides to the active item (NAV-05) with a slight
   * horizontal stretch on the way; the content switch itself stays instant,
   * as UITabBarController's. The icon of the tab you are on is filled, as SF
   * Symbols' are. */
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
  /** The filled icons: the outline's shape (lib/icons.js) with its details knocked out.
   * @type {Record<string, string>} */
  const FILLED = {
    home: '<path fill="currentColor" d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"></path>',
    movies: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M5.4 3.6h13.2a2.8 2.8 0 0 1 2.8 2.8v11.2a2.8 2.8 0 0 1-2.8 2.8H5.4a2.8 2.8 0 0 1-2.8-2.8V6.4a2.8 2.8 0 0 1 2.8-2.8zM4.9 6h2v2h-2zm0 5h2v2h-2zm0 5h2v2h-2zM17.1 6h2v2h-2zm0 5h2v2h-2zm0 5h2v2h-2z"></path>',
    shows: '<rect x="3" y="6" width="18" height="12.5" rx="2" fill="currentColor"></rect><path d="M8.5 21.6h7M8.5 2.5 12 6l3.5-3.5"></path>',
    search: '<g stroke-width="2.7"><circle cx="11" cy="11" r="6.2"></circle><path d="m20 20-4.4-4.4"></path></g>'
  };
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
      onclick={() => switchTab(it.tab)}>{#if idx === i}<svg class="i" viewBox="0 0 24 24" aria-hidden="true">{@html FILLED[it.tab]}</svg>{:else}<Icon name={it.icon} />{/if}<span>{it.label}</span></button
    >
  {/each}
</nav>
