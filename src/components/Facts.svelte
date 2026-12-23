<script>
  /* What the file holds and who made the film, in columns under a title page's
   * buttons. For reading only: a file with 30 subtitle languages says how many
   * more there are, and the player's own menus list and pick them. */
  import { videoStream, resLabel, codecPretty, chLayout, isAtmos, isCommentary, langName, describeTracks } from '../lib/tracks.js';
  import { fmtDate } from '../lib/format.js';
  import { P } from '../lib/player.svelte.js';

  /** @type {{ item: Jf.BaseItemDto, src: Jf.MediaSourceInfo | null }} */
  let { item, src } = $props();

  /* The languages this household reads first; the rest keep file order. */
  const SUB_PREF = ['English', 'German', 'Russian'];
  const NAMED = 3;

  const v = $derived(src ? videoStream(src) : null);
  const streams = $derived(src?.MediaStreams || []);

  const video = $derived.by(() => {
    if (!v) return null;
    const range = (v.VideoRangeType || v.VideoRange || '').toUpperCase();
    const dovi = range.includes('DOVI') || /dolby ?vision/i.test(v.Title || '');
    const fps = v.RealFrameRate || v.AverageFrameRate;
    return {
      main: [v.Width && v.Height ? v.Width + ' × ' + v.Height : resLabel(v.Width, v.Height), (v.Codec || '').toUpperCase() + (v.BitDepth ? ' ' + v.BitDepth + '-bit' : '')],
      sub: [
        dovi && (v.DvProfile != null ? 'DV profile ' + v.DvProfile + (v.DvBlSignalCompatibilityId != null ? '.' + v.DvBlSignalCompatibilityId : '') : 'Dolby Vision'),
        range.includes('HDR10') ? (dovi ? 'HDR10 fallback' : 'HDR10') : range.includes('HLG') && 'HLG',
        fps && Math.round(fps * 1000) / 1000 + ' fps'
      ]
    };
  });

  /** @param {string} main @param {string[]} rest */
  const more = (main, rest) => (rest.length ? main + ' +' + rest.length + ' more' : main);

  /* The track play would pick, then the other languages there are. */
  const audio = $derived.by(() => {
    const all = streams.filter((s) => s.Type === 'Audio');
    const order = describeTracks(src, item).audio.map((a) => a.index);
    all.sort((a, b) => order.indexOf(a.Index) - order.indexOf(b.Index));
    const s = all[0];
    if (!s) return null;
    const lang = langName(s.Language);
    const others = [...new Set(all.slice(1).filter((x) => !isCommentary(x)).map((x) => langName(x.Language)))].filter((l) => l !== lang);
    return {
      main: [codecPretty(s.Codec) + (isAtmos(s) ? ' Atmos' : '') + (chLayout(s) ? ' ' + chLayout(s) : ''), s.Language ? lang : ''],
      sub: [
        (s.Codec || '').toLowerCase() === 'truehd' && 'plays as DD+ Atmos',
        others.length ? 'also ' + more(others.slice(0, 2).join(', '), others.slice(2)) : '',
        all.some(isCommentary) && 'commentary'
      ]
    };
  });

  /* One name per language: this says which languages there are, not which stream
     variants. A language whose every track is forced says so — those aren't full
     subtitles. */
  const subs = $derived.by(() => {
    /** @type {Map<string, boolean>} */
    const by = new Map();   // language → only forced tracks
    for (const s of streams) if (s.Type === 'Subtitle') by.set(langName(s.Language), (by.get(langName(s.Language)) ?? true) && !!s.IsForced);
    if (!by.size) return { main: ['None'], sub: [] };
    /** @param {string} l */
    const rank = (l) => (SUB_PREF.includes(l) ? SUB_PREF.indexOf(l) : SUB_PREF.length);
    const names = [...by].sort((a, b) => rank(a[0]) - rank(b[0])).map(([l, forced]) => l + (forced ? ' (forced)' : ''));
    const rest = names.length - NAMED;
    return { main: [names.slice(0, NAMED).join(', ')], sub: [rest > 0 && '+' + rest + (rest === 1 ? ' language' : ' languages')] };
  });

  /* A file far above what the stall watchdog measured this session (P.link): say
     so before a long buffering session. Only from a real measurement, and only
     for 30 min — the TV may have moved networks. */
  const LINK_FRESH_MS = 30 * 60 * 1000;
  const file = $derived.by(() => {
    if (!src) return null;
    const need = src.Bitrate ? src.Bitrate / 1e6 : 0;
    const l = P.link;
    const slow = l && need && Date.now() - l.at <= LINK_FRESH_MS && l.got < need * 0.85;
    return {
      main: [src.Size ? (src.Size / 1073741824).toFixed(1) + ' GB' : '', need ? Math.round(need) + ' Mbit/s' : ''],
      sub: [slow ? 'the TV got about ' + l.got + ' earlier, expect buffering' : item.DateCreated && 'added ' + fmtDate(item.DateCreated)],
      warn: !!slow
    };
  });

  const crew = $derived.by(() => {
    /** @param {Jf.PersonKind} t @returns {string[]} */
    const of = (t) => [...new Set((item.People || []).filter((p) => p.Type === t).map((p) => p.Name || ''))].filter(Boolean).slice(0, 2);
    const [dir, wri] = [of('Director'), of('Writer')];
    const studio = item.Studios?.[0]?.Name;
    if (dir.length) return { name: 'Director', main: [dir.join(', ')], sub: [wri.length ? 'written by ' + wri.join(', ') : studio] };
    if (wri.length) return { name: 'Writer', main: [wri.join(', ')], sub: [studio] };
    return studio ? { name: 'Studio', main: [studio], sub: [] } : null;
  });

  /** @type {{ name: string, main: (string | false | 0 | null | undefined)[], sub: (string | false | 0 | null | undefined)[], warn?: boolean }[]} */
  const cols = $derived(
    [
      video && { name: 'Video', ...video },
      audio && { name: 'Audio', ...audio },
      src && { name: 'Subtitles', ...subs },
      file && { name: 'File', ...file },
      crew
    ].filter((c) => !!c)
  );
</script>

{#if cols.length}
  <dl class="facts">
    {#each cols as c (c.name)}
      <div class="fact">
        <dt class="eyebrow">{c.name}</dt>
        <dd class="main">{c.main.filter(Boolean).join(' · ')}</dd>
        {#if c.sub.some(Boolean)}<dd class="more" class:warn={c.warn}>{c.sub.filter(Boolean).join(' · ')}</dd>{/if}
      </div>
    {/each}
  </dl>
{/if}
