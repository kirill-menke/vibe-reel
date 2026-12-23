<script>
  /* A cast member's titles in this library — opened with OK on a Cast rail
   * entry (MovieDetail). An ordinary 7-across .grid of library tiles; OK on
   * one opens its detail, and Back (the nav.svelte.js trail) returns here on
   * that tile, then to the detail page on the cast member. */
  import { onMount } from 'svelte';
  import Tile from '../components/Tile.svelte';
  import Loading from '../components/Loading.svelte';
  import LoadError from '../components/LoadError.svelte';
  import { api, imgUrl, GRID_FIELDS, itemPath, itemsPath } from '../lib/api.js';
  import { fmtDate } from '../lib/format.js';
  import { S, takeDetailFocus, onBack } from '../lib/nav.svelte.js';
  import { focusKeyInstant, focusFirst } from '../lib/focus.js';
  import { initials } from '../lib/words.js';

  let items = $state(/** @type {Jf.BaseItemDto[] | null} */ (null));
  let person = $state(/** @type {Jf.BaseItemDto | null} */ (null));
  let error = $state(/** @type {VR.ApiError | null} */ (null));
  const back = takeDetailFocus();

  const name = $derived(person?.Name || S.personName || '');
  const photo = $derived(person ? imgUrl(person, 'Primary', { h: 420 }) : null);
  /* "Born 25 May 1976 · Cork, Ireland" */
  const born = $derived(
    person
      ? [person.PremiereDate ? 'Born ' + fmtDate(person.PremiereDate) : '', person.ProductionLocations?.[0] || ''].filter(Boolean).join(' · ')
      : ''
  );
  const count = $derived(items ? items.length + (items.length === 1 ? ' title' : ' titles') + ' in your library' : '');

  async function load() {
    // a retry keeps the LoadError card up ("Retrying…", focus on
    // person-err-retry) until it succeeds — no flash to the spinner
    // the person's own record is only for the head of the page — its failure is harmless
    /** @type {Promise<Jf.BaseItemDto>} */ (api(itemPath(/** @type {string} */ (S.personId))))
      .then((p) => (person = p))
      .catch(() => {});
    try {
      /** @type {Jf.QueryResult} */
      const r = await api(
        itemsPath({
          PersonIds: S.personId,
          Recursive: true,
          IncludeItemTypes: 'Movie,Series',
          SortBy: 'ProductionYear,PremiereDate,SortName',
          SortOrder: 'Descending',
          Fields: GRID_FIELDS,
          Limit: 200
        })
      );
      items = r.Items || [];
      error = null;
    } catch (e) {
      error = /** @type {VR.ApiError} */ (e);
      return;
    }
    // a Back onto a tile deep in the grid jumps there (no glide from the top)
    if (!(back && (await focusKeyInstant(back)))) await focusFirst();
  }

  onMount(load);
</script>

<div class="screen">
  <div class="page">
    <div class="personhead">
      <div class="head">{#if photo}<img src={photo} alt="" />{:else if person}{initials(name)}{/if}</div>
      <div class="who">
        <div class="title">{name}</div>
        <div class="sub">{born}</div>
        <div class="overview">{person?.Overview || ''}</div>
      </div>
    </div>
    {#if error}
      <LoadError title="Couldn’t load {name ? name + '’s' : 'these'} titles" {error} retry={load} fkey="person-err" />
    {:else if !items}
      <Loading />
    {:else if !items.length}
      <!-- a guest star has no film or series of their own here: say so, and give
           focus somewhere to be (focusFirst lands on Back) instead of nowhere -->
      <div class="emptycard under">
        <div class="t">Nothing else with {name} in your library</div>
        <div class="actions"><button class="btn focus" data-focus="person-back" onclick={onBack}>Back</button></div>
      </div>
    {:else}
      <div class="grid-wrap person">
        <div class="gridcount">{count}</div>
        <div class="grid">
          {#each items as it (it.Id)}
            <Tile item={it} kind="added" />
          {/each}
        </div>
      </div>
    {/if}
  </div>
</div>
