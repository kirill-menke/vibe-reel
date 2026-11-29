<script module>
  /* The lists of the episode that is playing, by season, kept while it plays:
   * opening the panel again shows its season at once. Another episode asks
   * again — leaving one can mark it watched. The show's seasons are kept for
   * as long as episodes of that show play. */
  let keptFor = '';
  /** @type {Map<string, Jf.BaseItemDto[]>} */
  let kept = new Map();
  let seasonsFor = '';
  /** @type {Jf.BaseItemDto[] | null} */
  let keptSeasons = null;
</script>

<script>
  /* Episodes (P.panel === 'episodes'): the playing episode's season, in
   * ChapterPanel's shell — the narrow right panel in landscape, a bottom sheet
   * in portrait. One row per episode that has a file (IsMissing=false, so
   * every row plays): number, title and runtime, "Now playing" on the current
   * one, "Watched" on those seen. Text only — stills and synopses of episodes
   * not yet watched spoil. A tap hands the row's item to `onpick`.
   *
   * A show with more than one season has its heading as a button (.epseason,
   * styles/player-phone.css): it swaps the rows for the seasons (the listed
   * one ticked), and a season picked there is listed in the same panel. The
   * web has its own (web/src/player/EpisodePanel.svelte). */
  import Icon from '$p/components/Icon.svelte';
  import Sheet from '$p/components/Sheet.svelte';
  import { pickerIn, pickerOut, panelIn, panelOut } from './pickers.js';
  import { api, qs } from '$lib/api.js';
  import { cfg } from '$lib/config.js';
  import { fmtRuntime } from '$lib/format.js';
  import { P } from '$lib/player.svelte.js';

  /** @type {{ portrait?: boolean, onclose: () => void, onpick: (ep: Jf.BaseItemDto) => void }} */
  let { portrait = false, onclose, onpick } = $props();

  // the panel closes whenever another episode starts: what plays at mount is its subject
  const it = P.item;
  const season = it?.ParentIndexNumber;
  /** the season that plays: asked by its id, else by its number @type {{ key: string, id?: string, title: string }} */
  const own = { key: it?.SeasonId || 'own', id: it?.SeasonId || undefined, title: season == null ? 'Episodes' : season === 0 ? 'Specials' : 'Season ' + season };
  const isOwn = (/** @type {Jf.BaseItemDto} */ s) => (it?.SeasonId ? s.Id === it.SeasonId : s.IndexNumber === season);
  const nameOf = (/** @type {Jf.BaseItemDto} */ s) => (isOwn(s) ? own.title : s.IndexNumber === 0 ? 'Specials' : s.Name || 'Season ' + s.IndexNumber);

  if (it?.Id && keptFor !== it.Id) {
    keptFor = it.Id;
    kept = new Map();
  }
  if (it?.SeriesId && seasonsFor !== it.SeriesId) {
    seasonsFor = it.SeriesId;
    keptSeasons = null;
  }

  let shown = $state.raw(own);
  let eps = $state.raw(/** @type {Jf.BaseItemDto[] | null} */ (null));
  /** why there is no list: '' while it loads @type {'' | 'failed' | 'empty'} */
  let note = $state('');
  /** the seasons to switch between: null for a show with one, and until they are known */
  let seasons = $state.raw(/** @type {Jf.BaseItemDto[] | null} */ (null));
  const offer = (/** @type {Jf.BaseItemDto[]} */ got) => (seasons = got.length > 1 && got.some(isOwn) ? got : null);
  let picking = $state(false);

  /** @param {typeof own} s */
  function list(s) {
    shown = s;
    note = '';
    eps = kept.get(s.key) || null;
    if (eps || !it?.SeriesId) return;
    const lists = kept;
    /** @type {Promise<Jf.QueryResult>} */ (api(
      '/Shows/' + it.SeriesId + '/Episodes' +
        qs({ UserId: cfg.userId, SeasonId: s.id, Season: s.id ? undefined : season, IsMissing: false, EnableImageTypes: 'Primary,Thumb' })
    )).then(
      (r) => {
        const got = (r && r.Items) || [];
        if (got.length) lists.set(s.key, got);
        if (shown !== s) return;
        if (got.length) eps = got;
        else note = s === own ? 'failed' : 'empty';   // the one that plays has a file: an empty answer is a wrong one
      },
      () => {
        if (shown === s) note = 'failed';
      }
    );
  }
  list(own);

  if (keptSeasons) offer(keptSeasons);
  else if (it?.SeriesId) {
    const sid = it.SeriesId;
    /** @type {Promise<Jf.QueryResult>} */ (api('/Shows/' + sid + '/Seasons' + qs({ UserId: cfg.userId, IsMissing: false })))
      .then((r) => {
        const got = (r && r.Items) || [];
        if (seasonsFor === sid) keptSeasons = got;
        offer(got);
      })
      .catch(() => {});   // without them the panel is the playing season's list
  }

  let bodyEl = $state(/** @type {HTMLElement | null} */ (null));
  /* The portrait sheet is as high as its rows: swapping eight episodes for
   * three seasons would pull the heading away under the finger. From the first
   * swap on the body keeps the height it had (it may still grow). */
  function hold() {
    if (portrait && bodyEl) bodyEl.style.minHeight = bodyEl.offsetHeight + 'px';
  }
  function toggleSeasons() {
    hold();
    picking = !picking;
  }
  /** @param {Jf.BaseItemDto} s */
  function pickSeason(s) {
    picking = false;
    const to = isOwn(s) ? own : { key: /** @type {string} */ (s.Id), id: s.Id, title: nameOf(s) };
    if (to.key !== shown.key) list(to);
  }

  $effect(() => {
    /* Open on the playing episode, or on the ticked season. The list's own
     * scroll only: scrollIntoView would move the portrait player's page under
     * the sheet as well. */
    if (!bodyEl || !(picking || eps)) return;
    const sel = bodyEl.querySelector('[aria-current], [aria-checked="true"]');
    if (!sel) {
      bodyEl.scrollTop = 0;
      return;
    }
    const b = bodyEl.getBoundingClientRect();
    const c = sel.getBoundingClientRect();
    bodyEl.scrollTop += c.top - b.top - (b.height - c.height) / 2;
  });
</script>

{#snippet heading()}
  {#if seasons}
    <button class="epseason" type="button" aria-expanded={picking} onclick={toggleSeasons}>{shown.title}<Icon name="chevron-down" size="xs" /></button>
  {:else}{shown.title}{/if}
{/snippet}

{#snippet sheetHead()}
  <div class="sheet__head">
    <h2 class="sheet__title">{@render heading()}</h2>
    <button type="button" class="closebtn" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
  </div>
{/snippet}

{#snippet rows()}
  {#if picking && seasons}
    <div role="radiogroup" aria-label="Season">
      {#each seasons as s (s.Id)}
        {@const on = isOwn(s) ? shown === own : s.Id === shown.key}
        <button class="option {on ? 'option--selected' : ''}" type="button" role="radio" aria-checked={on} onclick={() => pickSeason(s)} data-component="SeasonOption">
          <Icon name="check" class="option__check {on ? '' : 'option__check--off'}" />
          <span class="option__main">
            <span class="option__title">{nameOf(s)}</span>
            {#if isOwn(s)}<span class="option__sub">Now playing</span>{/if}
          </span>
        </button>
      {/each}
    </div>
  {:else if eps}
    {#each eps as ep (ep.Id)}
      {@const cur = ep.Id === it?.Id}
      <button class="option {cur ? 'option--selected' : ''}" type="button" aria-current={cur ? 'true' : undefined} onclick={() => onpick(ep)} data-component="EpisodeOption">
        <span class="option__main">
          <span class="option__title">{ep.IndexNumber != null ? ep.IndexNumber + ' · ' : ''}{ep.Name}</span>
          {#if cur}<span class="option__sub">Now playing</span>{:else if ep.UserData?.Played}<span class="option__sub">Watched</span>{/if}
        </span>
        <span class="option__time">{fmtRuntime(ep.RunTimeTicks)}</span>
      </button>
    {/each}
  {:else if note === 'failed'}
    <p class="vr-empty" role="status">Couldn’t load the episodes</p>
    <button class="btn btn--surface btn--sm epretry" type="button" onclick={() => list(shown)}>Retry</button>
  {:else if note}
    <p class="vr-empty" role="status">No episodes yet</p>
  {:else}
    <p class="vr-empty" role="status" aria-label="Loading" style="display: grid; place-items: center"><span class="spinner"></span></p>
  {/if}
{/snippet}

{#if portrait}
  <div class="vr-picker" data-component="EpisodePicker" in:pickerIn|global out:pickerOut|global>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="scrim vr-sheetscrim" onclick={onclose}></div>
    <div class="vr-sheethost">
      <Sheet class="vr-sheet" title={shown.title} head={seasons ? sheetHead : undefined} {onclose} bind:bodyEl>{@render rows()}</Sheet>
    </div>
  </div>
{:else}
  <div class="panel panel--narrow" role="dialog" aria-label="Episodes" data-component="EpisodePicker" in:panelIn|global out:panelOut|global>
    <div class="panel__head">
      <h2 class="panel__title">{@render heading()}</h2>
      <button class="closebtn" type="button" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
    </div>
    <div class="panel__body" bind:this={bodyEl}>{@render rows()}</div>
  </div>
{/if}
