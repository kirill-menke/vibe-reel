<script>
  /* The facts line under a hero's title, the same on every page: what it is
   * (year, runtime …), its certificate, rating and genres, then the file's
   * badges (4K · Dolby Vision · DD+ Atmos). Empty parts are left out. */
  import Icon from './Icon.svelte';

  /** @type {{ parts?: (string | number | null | undefined | false)[], cert?: string | null, rating?: number | null,
   *   genres?: string[] | null, badges?: string[], ends?: string, children?: import('svelte').Snippet }} */
  let { parts = [], cert = '', rating = null, genres = null, badges = [], ends = '', children } = $props();
</script>

<div class="metarow">
  {#each parts.filter(Boolean) as p, i (i)}<span class="mt">{p}</span>{/each}
  {#if ends}<span class="mt ends">{ends}</span>{/if}
  {#if rating}<span class="star"><Icon name="star" inline />{rating.toFixed(1)}</span>{/if}
  {#if cert}<span class="fsk">{cert}</span>{/if}
  {#if genres?.length}<span class="genres">{genres.join(', ')}</span>{/if}
  {#if badges.length}<span class="badgerow">{#each badges as b (b)}<span class="chip">{b}</span>{/each}</span>{/if}
  {@render children?.()}
</div>
