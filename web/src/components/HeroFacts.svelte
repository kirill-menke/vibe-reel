<script>
  /* What Home's hero says about its title beyond the phone's one line, as the
   * TV's does: year · runtime · ★ · certificate, genres, the file's badges,
   * and the synopsis. Mounted into the shared hero's text column by
   * lib/herofacts.js; styles/home.css orders the column. An item from Recently
   * Added carries less (no synopsis, no file) and shows what it has. */
  import MetaLine from '$p/components/detail/MetaLine.svelte';
  import TechBadges from '$p/components/TechBadges.svelte';
  import { runtimeOf } from '$p/components/detail/detail.js';
  import { heroBadges } from '$lib/tracks.js';
  import { yearOf } from '$lib/format.js';

  /** @type {{ item: Jf.BaseItemDto }} */
  let { item } = $props();
  const genres = $derived((item.Genres || []).slice(0, 2).join(' · '));
  const badges = $derived(item.MediaSources?.length ? heroBadges(/** @type {VR.PlayerItem} */ (item)) : []);
</script>

<div class="hfacts" class:hfacts--title={item.Type !== 'Episode'}>
  <MetaLine parts={[yearOf(item), runtimeOf(item.RunTimeTicks)]} rating={item.CommunityRating} cert={item.OfficialRating} />
  {#if genres}<span class="hfacts__genres">{genres}</span>{/if}
  <TechBadges {badges} />
</div>
{#if item.Overview}<p class="hfacts__text">{item.Overview}</p>{/if}
