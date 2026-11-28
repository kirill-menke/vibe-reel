<script module>
  /* The list of the episode that is playing, kept while it plays: opening the
   * panel again shows it at once. Another episode asks again — leaving one
   * can mark it watched. */
  let keptFor = '';
  /** @type {Jf.BaseItemDto[]} */
  let kept = [];
</script>

<script>
  /* Episodes (P.panel === 'episodes'): the playing episode's season, in
   * ChapterPanel's shell — the narrow right panel in landscape, a bottom sheet
   * in portrait. One row per episode that has a file (IsMissing=false, so
   * every row plays): number, title and runtime, "Now playing" on the current
   * one, "Watched" on those seen. Text only — stills and synopses of episodes
   * not yet watched spoil. A tap hands the row's item to `onpick`. The web has
   * its own (web/src/player/EpisodePanel.svelte). */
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
  const title = season == null ? 'Episodes' : season === 0 ? 'Specials' : 'Season ' + season;

  const had = it && keptFor === it.Id ? kept : null;
  let eps = $state(/** @type {Jf.BaseItemDto[] | null} */ (had));
  let failed = $state(false);
  if (!had && it?.SeriesId && it.Id) {
    const id = it.Id;
    /** @type {Promise<Jf.QueryResult>} */ (api(
      '/Shows/' + it.SeriesId + '/Episodes' +
        qs({ UserId: cfg.userId, SeasonId: it.SeasonId, Season: it.SeasonId ? undefined : season, IsMissing: false, EnableImageTypes: 'Primary,Thumb' })
    ))
      .then((r) => {
        const list = (r && r.Items) || [];
        if (!list.length) throw new Error('no episodes');
        kept = list;
        keptFor = id;
        eps = list;
      })
      .catch(() => (failed = true));
  }

  let bodyEl = $state(/** @type {HTMLDivElement | null} */ (null));
  $effect(() => {
    /* Open on the playing episode. The list's own scroll only: scrollIntoView
     * would move the portrait player's page under the sheet as well. */
    if (!eps || !bodyEl) return;
    const cur = bodyEl.querySelector('[aria-current]');
    if (!cur) return;
    const b = bodyEl.getBoundingClientRect();
    const c = cur.getBoundingClientRect();
    bodyEl.scrollTop += c.top - b.top - (b.height - c.height) / 2;
  });
</script>

{#snippet list()}
  {#if eps}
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
  {:else if failed}
    <p class="vr-empty" role="status">Couldn’t load the episodes</p>
  {:else}
    <p class="vr-empty" role="status" aria-label="Loading" style="display: grid; place-items: center"><span class="spinner"></span></p>
  {/if}
{/snippet}

{#if portrait}
  <div class="vr-picker" data-component="EpisodePicker" in:pickerIn|global out:pickerOut|global>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="scrim vr-sheetscrim" onclick={onclose}></div>
    <div class="vr-sheethost">
      <Sheet class="vr-sheet" {title} {onclose} bind:bodyEl>{@render list()}</Sheet>
    </div>
  </div>
{:else}
  <div class="panel panel--narrow" role="dialog" aria-label="Episodes" data-component="EpisodePicker" in:panelIn|global out:panelOut|global>
    <div class="panel__head">
      <h2 class="panel__title">{title}</h2>
      <button class="closebtn" type="button" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
    </div>
    <div class="panel__body" bind:this={bodyEl}>{@render list()}</div>
  </div>
{/if}
