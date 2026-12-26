<script>
  /* Genres for the Movies / Shows grid: the Genre chip opens it; the sort is
   * the sort chip's menu and Unwatched its own chip (Library.svelte). Edits a
   * draft of the genres; only "Show N" applies it (setView → Library
   * re-queries in place), counting with the Unwatched chip as it stands.
   * Swiping the sheet down, the scrim or Close apply nothing.
   * params: { tab: 'movies'|'shows' }. */
  import { onDestroy, untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import { api, cached, revalidate } from '$lib/api.js';
  import { viewOf, setView } from '$lib/libview.svelte.js';
  import { closeSheet } from '../lib/router.svelte.js';
  import { fadeIn } from '../lib/safe.js';
  import { countPath, genresPath, genreList } from '../screens/Library.svelte';

  let { params = {} } = $props();

  const tab = untrack(() => (params.tab === 'shows' ? 'shows' : 'movies'));
  const noun = tab === 'shows' ? ['show', 'shows'] : ['movie', 'movies'];
  const cur = untrack(() => viewOf(tab));

  const un = !!cur.unwatched;
  let picked = $state(genreList(cur));

  /* ---- genres (the Library screen warmed this path) ---- */
  const gp = genresPath(tab);
  /** @type {Jf.QueryResult | null} */
  const gh = cached(gp);
  // a genre's Name is always set (Jf types it nullable)
  let allGenres = $state(gh ? /** @type {string[]} */ ((gh.Items || []).map((/** @type {Jf.BaseItemDto} */ x) => x.Name)) : null);
  const genreSkel = !gh; // skeleton pills first: the real chips dissolve in over them
  let dead = false;
  /** @type {Promise<Jf.QueryResult>} */ (revalidate(gp))
    .then((r) => !dead && (allGenres = /** @type {string[]} */ ((r.Items || []).map((/** @type {Jf.BaseItemDto} */ x) => x.Name))))
    .catch(/** @returns {unknown} */ () => !dead && !allGenres && (allGenres = []));

  /* a genre that's selected but no longer listed stays visible (and removable) */
  const genreChips = $derived([...new Set([...(allGenres || []), ...picked])]);

  /** @param {string} g */
  function toggleGenre(g) {
    picked = picked.includes(g) ? picked.filter((/** @type {string} */ x) => x !== g) : [...picked, g];
  }

  /* ---- "Show N": a Limit=0 count of the draft, debounced, newest wins ---- */
  const draft = $derived({ unwatched: un, genre: picked.join('|') });
  let count = $state(/** @type {number | null} */ (null));
  let counting = $state(false);
  let seq = 0;
  let timer = 0;
  $effect(() => {
    const d = draft;
    clearTimeout(timer);
    const mine = ++seq;
    counting = true;
    timer = setTimeout(async () => {
      try {
        /** @type {Jf.QueryResult} */
        const r = await api(countPath(tab, d));
        if (mine !== seq || dead) return;
        count = r.TotalRecordCount ?? 0;
      } catch {
        if (mine === seq && !dead) count = null;
      } finally {
        if (mine === seq && !dead) counting = false;
      }
    }, count === null ? 0 : 200);
  });

  /* "Show 12 unwatched movies" while the Unwatched chip is on */
  const showLabel = $derived(
    'Show ' + (count === null ? '' : count + ' ') + (un ? 'unwatched ' : '') + noun[count === 1 ? 0 : 1]
  );

  function apply() {
    setView(tab, { genre: draft.genre });
    closeSheet();
  }

  onDestroy(() => {
    dead = true;
    clearTimeout(timer);
  });
</script>

<Sheet title="Genres">
  <div class="group">
    {#if allGenres === null}
      <div class="chips chips--wrap" aria-hidden="true">
        {#each [64, 80, 56, 72, 90, 60] as w, i (i)}<Skeleton kind="pill" w="{w}px" />{/each}
      </div>
    {:else if !genreChips.length}
      <p class="group__foot">No genres in this library yet.</p>
    {:else}
      <div class="chips chips--wrap" use:fadeIn={genreSkel}>
        <button type="button" class="chip {picked.length ? '' : 'chip--on'}" aria-pressed={!picked.length} onclick={() => (picked = [])}>All</button>
        {#each genreChips as g (g)}
          <button type="button" class="chip {picked.includes(g) ? 'chip--on' : ''}" aria-pressed={picked.includes(g)} onclick={() => toggleGenre(g)}>{g}</button>
        {/each}
      </div>
      {#if picked.length > 1}<p class="group__foot">Titles in any of the picked genres.</p>{/if}
    {/if}
  </div>

  {#snippet foot()}
    <button class="btn btn--primary btn--block" type="button" onclick={apply} aria-busy={counting}>
      <span>{showLabel}</span>
    </button>
  {/snippet}
</Sheet>
