<script>
  import { onMount } from 'svelte';
  import DetailHero from '../components/DetailHero.svelte';
  import MetaRow from '../components/MetaRow.svelte';
  import ProgLine from '../components/ProgLine.svelte';
  import Facts from '../components/Facts.svelte';
  import Rail from '../components/Rail.svelte';
  import Icon from '../components/Icon.svelte';
  import CastRail from '../components/CastRail.svelte';
  import CollectionRail from '../components/CollectionRail.svelte';
  import { pickTrailer, trailerIds, openTrailer as playInApp } from '../lib/trailer.js';
  import { cfg } from '../lib/config.js';
  import { api, qs, errText, imgUrl, GRID_FIELDS } from '../lib/api.js';
  import { endsLine, watchClock } from '../lib/clock.svelte.js';
  import { fmtRuntime, fmtTime, ticksToSec, yearOf } from '../lib/format.js';
  import { pickSource, describeTracks, heroBadges } from '../lib/tracks.js';
  import { openItem, takeDetailFocus } from '../lib/nav.svelte.js';
  import { P, playItem } from '../lib/player.svelte.js';
  import { focusKey, focusKeyInstant } from '../lib/focus.js';
  import { setPlayed } from '../lib/played.js';
  import { toast } from '../lib/toast.svelte.js';

  /** @type {{ item: Jf.BaseItemDto }} */
  let { item } = $props();

  let similar = $state(/** @type {Jf.BaseItemDto[]} */ ([]));
  const src = $derived(pickSource(item));
  const bg = $derived(imgUrl(item, 'Backdrop', { w: 1920 }) || imgUrl(item, 'Primary', { h: 1080 }));
  /* The watched toggle's answer. Kept here rather than written into `item`,
   * which belongs to Detail.svelte. */
  let udNow = $state(/** @type {Jf.UserItemData | null} */ (null));
  const ud = $derived(udNow || item.UserData || {});
  const resumeSec = $derived(ticksToSec(ud.PlaybackPositionTicks));
  const canResume = $derived(resumeSec > 30);
  const pct = $derived(ud.PlayedPercentage ? Math.min(100, ud.PlayedPercentage) : 0);
  /* "1h 54m left · ends 22:41": does it fit tonight? Beside the bar for a film
   * that was started, else in the facts line. */
  const ends = $derived(endsLine({ RunTimeTicks: item.RunTimeTicks, UserData: ud }));
  onMount(watchClock);
  /* The file's headline badges (4K · Dolby Vision · DD+ Atmos); the rest of what
     it holds is in Facts. */
  const badges = $derived(heroBadges(item));
  function toggleWatched() {
    const want = !ud.Played;
    setPlayed(item.Id, want)
      .then((r) => {
        udNow = r || { ...ud, Played: want, PlaybackPositionTicks: 0 };
        toast(want ? 'Marked watched' : 'Marked unwatched');
      })
      .catch((err) => toast('Couldn’t update: ' + errText(err)));
  }

  /* Trailer: TMDB's YouTube list from Jellyfin, played in our own player — the
   * best one, the next ones if it can't be had, the YouTube app last. */
  const trailer = $derived(pickTrailer(item));
  function openTrailer() {
    playInApp(trailer, { title: item.Name, art: bg, more: trailerIds(item) });
  }
  /* The film's TMDB collection, if it has one (see CollectionRail). */
  const collId = $derived(item.Type === 'Movie' ? item.ProviderIds?.TmdbCollection || '' : '');
  /** @type {(value?: unknown) => void} the Promise's resolve */
  // svelte-ignore non_reactive_update — assigned synchronously by the Promise executor on the next line, before the template first reads it, and never again
  let collDone;
  const collP = new Promise((r) => (collDone = r));

  const tagline = $derived((item.Taglines && item.Taglines[0]) || '');

  /* An episode's own page wears its show's logo; the episode is the line under the facts. */
  const isEp = $derived(item.Type === 'Episode');
  const epLine = $derived.by(() => {
    if (!isEp) return '';
    const end = item.IndexNumberEnd != null && item.IndexNumberEnd !== item.IndexNumber ? '–' + item.IndexNumberEnd : '';
    const num = item.IndexNumber != null ? 'S' + (item.ParentIndexNumber ?? 0) + ':E' + item.IndexNumber + end : '';
    return [num, item.SeriesName ? item.Name : ''].filter(Boolean).join(' · ');
  });

  onMount(async () => {
    // Seed the track selection so the player menu opens on the right rows.
    P.detailItem = item;
    P.source = src;
    P.series = null;
    const t = describeTracks(src, item);
    P.audioIndex = t.defaultAudio;
    P.subIndex = t.defaultSub;

    /* Back along the detail trail (nav.svelte.js) lands on the element this
       page was left from — a cast member, a More Like This tile, "Go to show".
       The tiles only exist once /Similar has answered. focusKeyInstant: the
       remounted page starts at the top, and a glide down to a rail (0 → 1375 px
       for More Like This, measured on the TV) only showed the page being rebuilt. */
    const back = takeDetailFocus();
    let similarDone;
    const similarP = new Promise((r) => (similarDone = r));
    /* Tiles on the async rails (More Like This, the collection) aren't there
       yet — those restores wait for their rail below. */
    /** @param {string | null} k */
    const lateTile = (k) => k && (k.startsWith('tile-') || k.startsWith('lk-'));
    if (!back || !(await focusKeyInstant(back))) {
      if (!lateTile(back)) await focusKey('play');
    }
    if (!collId) collDone();

    /** @type {Promise<Jf.QueryResult>} */ (api('/Items/' + item.Id + '/Similar' + qs({ userId: cfg.userId, Limit: 12, Fields: GRID_FIELDS })))
      .then((r) => {
        similar = r.Items || [];
      })
      .catch(() => {})
      .finally(similarDone);

    if (back && back.startsWith('tile-')) {
      await similarP;
      if (!(await focusKeyInstant(back))) await focusKey('play');
    } else if (back && back.startsWith('lk-')) {
      await collP;
      if (!(await focusKeyInstant(back))) await focusKey('play');
    }
  });
</script>

<div class="screen">
  <div class="page">
    <DetailHero kind="movie" {bg} {item} title={(isEp && item.SeriesName) || item.Name || ''} {tagline} epline={epLine} overview={item.Overview}>
      {#snippet meta()}
        <MetaRow
          parts={[yearOf(item), fmtRuntime(item.RunTimeTicks)]}
          ends={canResume ? '' : ends}
          rating={item.CommunityRating}
          cert={item.OfficialRating}
          genres={item.Genres?.slice(0, 3)}
          {badges}
        />
      {/snippet}
      {#if canResume && ends}<ProgLine {pct} text={ends} />{/if}
      <div class="actions">
        <button class="btn primary focus" data-focus="play" onclick={() => playItem(item, canResume ? Math.floor(resumeSec) : 0)}
          ><Icon name="play" inline />{canResume ? 'Resume · ' + fmtTime(resumeSec) : 'Play'}</button
        >
        {#if canResume}
          <button class="btn focus" data-focus="restart" onclick={() => playItem(item, 0)}><Icon name="restart" inline />Start over</button>
        {/if}
        {#if trailer}
          <button class="btn focus" data-focus="trailer" onclick={openTrailer}><Icon name="trailer" inline />Trailer</button>
        {/if}
        <button class="btn focus watchbtn" class:on={ud.Played} data-focus="watched" aria-pressed={!!ud.Played} onclick={toggleWatched}
          ><Icon name="checkthin" inline />{ud.Played ? 'Watched' : 'Mark watched'}</button
        >
        {#if isEp && item.SeriesId}
          <button class="btn focus" data-focus="goseries" onclick={() => openItem(/** @type {string} */ (item.SeriesId), 'Series')}
            ><Icon name="tv" inline />Go to show</button
          >
        {/if}
      </div>
    </DetailHero>

    <Facts {item} {src} />
    <CastRail people={item.People} />
    {#if collId}
      <CollectionRail id={collId} self={item.ProviderIds?.Tmdb} owned onready={collDone} />
    {/if}
    {#if similar.length}<Rail title="More Like This" items={similar} />{/if}
  </div>
</div>
