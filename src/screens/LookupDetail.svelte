<script>
  /* Detail view for a Search result that isn't a Jellyfin item yet — the
   * counterpart of MovieDetail / SeriesDetail for a title you don't have. It is
   * assembled from mlMetadata() (Sonarr/Radarr: overview, fanart, runtime,
   * genres, rating, certification, and for a show already in Sonarr every
   * episode's title/overview/air date/still) and is the same page as theirs.
   * Where Play sits, this one has Add to library; once added (or if the title
   * already was), that becomes the live state of its download, off the activity
   * poll. What only a file can tell — tech badges, audio tracks, Jellyfin cast —
   * has no equivalent before download.
   *
   * Sonarr lists a series' episodes only once it has been added, so a show not
   * in the library shows its overview and no episode list; adding it evicts the
   * cached metadata (lookup.svelte.js) and the list is fetched again here. */
  import { onMount, onDestroy } from 'svelte';
  import DetailHero from '../components/DetailHero.svelte';
  import MetaRow from '../components/MetaRow.svelte';
  import Episodes from '../components/Episodes.svelte';
  import Icon from '../components/Icon.svelte';
  import CollectionRail from '../components/CollectionRail.svelte';
  import { S, openPending, takeDetailFocus } from '../lib/nav.svelte.js';
  import { findShowTrailer, openTrailer as playInApp } from '../lib/trailer.js';
  import { TICKS } from '../lib/api.js';
  import { fmtDate, fmtRuntime } from '../lib/format.js';
  import { mlMetadata } from '../lib/medialib.js';
  import { ringClass, statLabel } from '../lib/activity.svelte.js';
  import { etaWords, plainTitle } from '../lib/words.js';
  import { fanartUrl, addState, addToLibrary, lookupGroup } from '../lib/lookup.svelte.js';
  import { toast } from '../lib/toast.svelte.js';
  import { focusKey, focusKeyInstant, focusFirst } from '../lib/focus.js';
  import { canStream, playPending } from '../lib/pendingplay.js';
  import { refreshMe, quotaFull, quotaLine, quotaWords } from '../lib/me.svelte.js';

  // S.screen === 'lookup' is only ever set together with S.lookup (openLookup)
  const item = /** @type {Reel.LookupResult | Reel.LookupRef} */ (S.lookup);
  const tv = item.type === 'tv';

  /* null until it lands; the lookup result carries the screen until then (and
   * for good, if the metadata call fails). */
  /* Typed on the initializer, not the declaration: an annotated `let` would be narrowed to its
   * `null` initializer at the top level, and every `$derived(info?.…)` read as `never`. */
  let info = $state(/** @type {Reel.Metadata | null} */ (null));
  async function loadMeta() {
    try {
      info = await mlMetadata(item.type, item.id);
    } catch {
      /* metadata is a bonus — title/year/overview/poster come with the result */
    }
  }

  /* The trailer: Radarr's for a movie (in the metadata). Sonarr has none, so a
     show's is the one reel-api finds on YouTube (findShowTrailer), asked
     alongside the metadata: the button appears when it lands, and not at all
     when nothing certain is found. Played in our own player (openTrailer). */
  let showTrailer = $state(/** @type {string | null} */ (null));
  const trailer = $derived(info?.trailer || showTrailer);
  onMount(() => (tv ? findShowTrailer(item.id, (t) => (showTrailer = t)) : undefined));
  function openTrailer() {
    playInApp(trailer, { title: title, art: bg });
  }
  const collId = $derived(!tv && info?.collection ? info.collection.id : '');
  /** @type {(value?: unknown) => void} the Promise's resolve */
  // svelte-ignore non_reactive_update — assigned synchronously by the Promise executor on the next line, before the template first reads it, and never again
  let collDone;
  const collP = new Promise((r) => (collDone = r));

  /* Not `state`: svelte2tsx would read every `$state(...)` here as a store subscription to it. */
  const addSt = $derived(addState(item));
  /* A normal user at their quota (GET /api/me, asked on mount): Add stays the
   * same element (data-focus lk-add, so focus survives the switch either way)
   * but reads "Quota full (10/10 movies)", greyed, and OK only says why. */
  const full = $derived((addSt === 'idle' || addSt === 'error') && quotaFull(item.type));
  const group = $derived(lookupGroup(item));

  /* Adding a show makes its episode list exist — refetch once it's in. */
  let refetched = false;
  $effect(() => {
    if (tv && addSt === 'done' && !refetched) {
      refetched = true;
      loadMeta();
    }
  });

  const title = $derived(info?.title || item.title);
  const bg = $derived(fanartUrl(info?.fanart || info?.poster || item.poster));
  const year = $derived(info?.year || item.year || null);
  const overview = $derived(info?.overview || item.overview || '');
  const runtime = $derived(info?.runtime_min ? fmtRuntime(info.runtime_min * 60 * TICKS) : '');
  /* "2019– " for a running show, as SeriesDetail writes it */
  const yr = $derived(year ? year + (tv && /^continuing$/i.test(info?.status || '') ? '– ' : '') : '');

  /* The button once there is nothing to add: the live download state when the
   * title has grabs in flight, else where it stands. */
  const stat = $derived.by(() => {
    if (group) return etaWords((tv && group.status === 'downloading' ? 'Downloading · ' : '') + statLabel(group));
    if (addSt === 'added') return 'In your library';
    if (addSt === 'done') return 'Added — searching for a download';
    return '';
  });

  /* What Add will do, above the button — from the arr's own release status
   * (Radarr: tba/announced/inCinemas/released, Sonarr: upcoming/continuing/
   * ended). The payload has no cast, so the hero shows none. */
  const addHint = $derived.by(() => {
    const st = (info?.status || '').toLowerCase();
    if (tv) {
      if (st === 'upcoming') return 'Not aired yet — episodes download on their own as they air';
      if (st === 'ended') return 'Downloads every episode · you can start watching while they download';
      return 'Downloads every aired episode, then new ones as they air · watch while it downloads';
    }
    if (st === 'announced' || st === 'tba') return 'Not released yet — it downloads on its own once it’s out';
    if (st === 'incinemas') return 'Still in cinemas — it downloads as soon as a release turns up';
    return 'Finds the best release and downloads it · you can start watching while it downloads';
  });

  /* OK on the status: the download's own page (live progress, watch while it
   * downloads) once there is one, else say where things stand. */
  function statClick() {
    if (group) openPending(group.key);
    else if (addSt === 'adding') return;
    else toast(addSt === 'added' ? '“' + title + '” is already in your library' : 'Looking for a download — progress shows here once one starts');
  }

  /* ---- watch while downloading, right here ----
   * Once the grab Add started has bytes on disk it can play through the same
   * stream endpoint PendingDetail uses — offered as the button in front of
   * the status, so "Add → wait → Watch" never needs a detour through the
   * download's own page. The probe can take a moment on first press, hence the
   * "Starting…" label (feedback well inside 200 ms). */
  const streamable = $derived(group ? group.items.find(canStream) || null : null);
  let starting = $state(false);
  async function watch() {
    if (starting || !streamable) return;
    starting = true;
    const it = streamable;
    const em = tv ? episodes.find((e) => e.season === it.season && e.episode === it.episode) : null;
    try {
      await playPending(it, group, em);
    } finally {
      starting = false;
    }
  }
  /* The first time it turns up, move focus onto it — but only off the status
     button Add left focus on (or from nowhere), never off an episode row or
     season pill the user walked to. */
  let offered = false;
  $effect(() => {
    if (!streamable || offered) return;
    offered = true;
    const a = /** @type {HTMLElement | null} */ (document.activeElement);
    if (!a || a === document.body || a.dataset?.focus === 'lk-stat') focusKey('lk-watch');
  });

  /* ---- tv: season pills + episode rows, like SeriesDetail ----
   * Specials (season 0) go last, the way they trail the real seasons. */
  const episodes = $derived(info?.episodes || []);
  const seasonNums = $derived(
    [...new Set(episodes.map((e) => e.season).filter((n) => n != null))].sort((a, b) => (a || 1e9) - (b || 1e9))
  );
  /** @type {number | null} */
  let selSeason = $state(null);
  const curSeason = $derived(selSeason != null && seasonNums.includes(selSeason) ? selSeason : seasonNums[0]);
  const eps = $derived(
    episodes.filter((e) => e.season === curSeason).sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0))
  );
  const nSeasons = $derived(seasonNums.filter((n) => n > 0).length);
  const nEps = $derived(episodes.filter((e) => /** @type {number} */ (e.season) > 0).length);

  /** @param {number} n */
  const seasonName = (n) => (n === 0 ? 'Specials' : 'Season ' + n);
  const seasonSum = $derived.by(() => {
    if (curSeason == null) return '';
    const first = eps.find((e) => e.air_date)?.air_date;
    return [seasonNums.length === 1 ? seasonName(curSeason) : '', first ? first.slice(0, 4) : '', eps.length + (eps.length === 1 ? ' episode' : ' episodes')]
      .filter(Boolean)
      .join(' · ');
  });

  /** @param {Reel.EpisodeMetadata} e @returns {VR.EpCard} */
  const epCard = (e) => ({
    key: 'lkep-' + e.season + '-' + e.episode,
    num: e.episode,
    name: e.title || '',
    still: e.still || null,
    sub: [runtime, e.air_date ? fmtDate(e.air_date) : ''].filter(Boolean).join(' · '),
    plot: e.overview || '',
    plays: false,
    open: () => epClick(e)
  });

  /* An episode here is information, not a way to play: say why OK does nothing. */
  /** @param {Reel.EpisodeMetadata} e */
  function epClick(e) {
    if (e.has_file) toast('Downloaded — it will be in your library once Jellyfin picks it up');
    else if (addSt === 'idle' || addSt === 'error') toast('Add “' + title + '” to your library to watch it');
    else toast('Not downloaded yet');
  }

  /* Adding swaps the Add button for the status button (one element from
     "Adding…" to the outcome, so focus rides along); a failure brings Add back
     as "Try again". Either way focus must land on whichever exists — a movie
     has nothing else to focus. */
  async function add() {
    if (full) {
      toast('You have ' + quotaWords(item.type) + '. Delete one in My library (your picture on the tab row) to add another.');
      return;
    }
    const p = addToLibrary(item); // flips the state to 'adding' synchronously
    await focusKey('lk-stat');
    await p;
    if (!alive) return;
    const a = document.activeElement;
    if (!a || a === document.body) {
      if (!(await focusKey('lk-stat')) && !(await focusKey('lk-add'))) await focusFirst();
    }
  }

  /* The add and the metadata fetch can take seconds (30 s at worst); Back in
     the meantime mounts the previous screen, and while that one is still
     loading focus sits on <body> — the focusFirst() fallbacks below would then
     grab its first element before its own focus restore runs. */
  let alive = true;
  onDestroy(() => (alive = false));

  onMount(async () => {
    /* Back from a film of this one's collection lands on its tile, once the
       metadata (which names the collection) and the rail are in. */
    const back = takeDetailFocus();
    if (!(await focusKey('lk-watch')) && !(await focusKey('lk-add')) && !(await focusKey('lk-stat'))) await focusFirst();
    await loadMeta();
    if (!alive) return;
    // the quota for the Add button — after the screen's own work, off the key path
    refreshMe({ maxAge: 60000 });
    if (back) {
      if (collId) await collP;
      if (!alive) return;
      // Only if the D-pad hasn't moved on from the button focused above.
      // Instant, like every return to a remembered spot: a glide from the
      // top down to the rail only showed the page being rebuilt.
      const a = document.activeElement;
      if (!a || a === document.body || a.closest('.hero .actions')) await focusKeyInstant(back);
    }
    if (!document.activeElement || document.activeElement === document.body) focusFirst();
  });
</script>

<div class="screen">
  <div class="page">
    <!-- a show without its episodes (Sonarr lists them once it is added) is laid out like a film -->
    <DetailHero kind={tv && (eps.length || item.added) ? 'series' : 'movie'} {bg} title={plainTitle(title, year)} {overview}>
      {#snippet meta()}
        <MetaRow
          parts={tv && nSeasons ? [yr, nSeasons + (nSeasons === 1 ? ' season' : ' seasons'), nEps + ' episodes'] : [yr, runtime]}
          rating={info?.rating}
          cert={info?.certification}
          genres={info?.genres?.slice(0, 3)}
        />
      {/snippet}
      {#if full}<div class="lkhint">Delete a title in My library to make room.</div>
      {:else if addSt === 'idle' || addSt === 'error'}<div class="lkhint">{info ? addHint : ''}</div>
      {:else if group}
        <div class="dlline {ringClass(group)}"><div class="progbar"><i style="width:{Math.round((group.progress || 0) * 100)}%"></i></div></div>
      {/if}
      <div class="actions">
        {#if addSt === 'idle' || addSt === 'error'}
          <button class="btn focus" class:primary={!full} class:quiet={full} data-focus="lk-add" onclick={add}
            >{#if full}Quota full ({quotaLine(item.type)}){:else}<Icon name="plus" inline />{addSt === 'error' ? 'Try again · Add to library' : 'Add to library'}{/if}</button
          >
        {:else}
          {#if streamable}
            <button class="btn primary focus" data-focus="lk-watch" onclick={watch}
              ><Icon name="play" inline />{starting ? 'Starting…' : 'Watch while downloading' + (tv ? ' · S' + (streamable.season || 0) + ':E' + (streamable.episode || 0) : '')}</button
            >
          {/if}
          <!-- Focusable, unlike a download page's status line: after Add on a movie
               it is the only thing left on the screen to stand on. OK opens the
               download's page once there is one. -->
          <button class="btn stat focus" class:quiet={!group} data-focus="lk-stat" onclick={statClick}
            >{#if addSt === 'added' && !group}<Icon name="check" inline />{:else if group}<Icon name="download" inline />{/if}{addSt === 'adding' ? 'Adding…' : stat}</button
          >
        {/if}
        {#if trailer}
          <button class="btn focus" data-focus="lk-trailer" onclick={openTrailer}><Icon name="trailer" inline />Trailer</button>
        {/if}
      </div>
    </DetailHero>

    {#if tv && eps.length}
      <Episodes
        seasons={seasonNums.length > 1 ? seasonNums.map((n) => ({ key: 'lkseason-' + n, name: seasonName(n), active: n === curSeason, pick: () => (selSeason = n) })) : []}
        eps={eps.map(epCard)}
        list={String(curSeason)}
        sum={seasonSum}
      />
    {/if}

    {#if collId}
      <CollectionRail id={collId} self={item.id} owned={addSt === 'added'} onready={collDone} />
    {/if}
  </div>
</div>
