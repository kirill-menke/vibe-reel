<script>
  /* Genres for the Movies / Shows grid: a list that hangs under the Genre
   * control (App.svelte: a popover). A click on a genre filters the grid behind
   * it at once and the list stays up, so a second genre is one more click ("any
   * of them"); "All" clears. The phone's sheet (phone/src/sheets/Filter.svelte)
   * edits a draft and applies it with a button, because there it covers the grid.
   * params: { tab: 'movies'|'shows' }. */
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import Sheet from '$p/components/Sheet.svelte';
  import Skeleton from '$p/components/Skeleton.svelte';
  import Icon from '$p/components/Icon.svelte';
  import { cached, revalidate } from '$lib/api.js';
  import { viewOf, setView } from '$lib/libview.svelte.js';
  import { genresPath, genreList } from '$p/screens/Library.svelte';

  let { params = {} } = $props();

  const tab = untrack(() => (params.tab === 'shows' ? 'shows' : 'movies'));
  let picked = $state(genreList(viewOf(tab)));

  /* the Library screen warmed this path */
  const path = genresPath(tab);
  /** @type {(r: Jf.QueryResult | null) => string[]} */
  const names = (r) => (r?.Items || []).map((x) => /** @type {string} */ (x.Name));
  const warm = /** @type {Jf.QueryResult | null} */ (cached(path));
  let all = $state(warm ? names(warm) : null);
  let dead = false;
  onDestroy(() => (dead = true));
  /** @type {Promise<Jf.QueryResult>} */ (revalidate(path)).then(
    (r) => {
      if (!dead) all = names(r);
    },
    () => {
      if (!dead && !all) all = [];
    }
  );
  /* a genre that is picked but no longer listed stays visible (and removable) */
  const list = $derived([...new Set([...(all || []), ...picked])]);

  /** @param {string[]} next */
  function apply(next) {
    picked = next;
    setView(tab, { genre: next.join('|') });
  }
  /** @param {string} g */
  const toggle = (g) => apply(picked.includes(g) ? picked.filter((/** @type {string} */ x) => x !== g) : [...picked, g]);

  /* under the control that opened it: from its left edge, or up to its right
   * one where the window ends first */
  let el = $state(/** @type {HTMLDivElement | null} */ (null));
  const GAP = 8;
  function place() {
    const host = /** @type {HTMLElement | null | undefined} */ (el?.closest('.wsheethost'));
    const by = [...document.querySelectorAll('.route:not([hidden]) .lib .chip[aria-haspopup="dialog"]')].at(-1)?.getBoundingClientRect();
    if (!host || !by) return;
    const w = host.offsetWidth;
    host.style.left = Math.max(GAP, by.left + w <= innerWidth - GAP ? by.left : by.right - w) + 'px';
    host.style.top = by.bottom + GAP + 'px';
    host.style.setProperty('--room', innerHeight - by.bottom - 2 * GAP + 'px');
  }
  onMount(() => {
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  });

  /* the keyboard lands on the picked genre, else on All — once the list is in */
  let landed = false;
  $effect(() => {
    if (landed || all === null) return;
    landed = true;
    tick().then(() => {
      place();
      const a = document.activeElement;
      if (a && a !== document.body && a.closest('[role="dialog"]') && !a.matches('[role="dialog"]')) return;
      /** @type {HTMLElement | null | undefined} */ (el?.querySelector('.gpick--on') || el?.querySelector('.gpick'))?.focus();
    });
  });
</script>

{#snippet row(/** @type {string} */ label, /** @type {boolean} */ on, /** @type {() => void} */ go)}
  <button type="button" class="gpick" class:gpick--on={on} aria-pressed={on} onclick={go}><span>{label}</span>{#if on}<Icon name="check" size="sm" />{/if}</button>
{/snippet}

<Sheet title="Genres">
  <div class="gpicks" bind:this={el}>
    {#if all === null}
      {#each [64, 80, 56, 72, 90, 60] as w, i (i)}<span class="gpick" aria-hidden="true"><Skeleton kind="line" w="{w}px" /></span>{/each}
    {:else if !list.length}
      <p class="gpicks__none">No genres in this library yet.</p>
    {:else}
      {@render row('All', !picked.length, () => apply([]))}
      {#each list as g (g)}{@render row(g, picked.includes(g), () => toggle(g))}{/each}
    {/if}
  </div>
</Sheet>
