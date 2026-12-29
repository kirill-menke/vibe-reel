/* Web build: Jellyfin's HLS fMP4 stream, appended to a MediaSource by segfeed.js.
 *
 * The desktop browsers get what the phone gets from Jellyfin — the HLS fMP4
 * remux (video copied, audio copied or converted; tracks.js webProfile()) — but
 * Firefox has no HLS player at all and Chrome's is not one to build on, so the
 * segments go through segfeed.js like a trailer: the playlist is Jellyfin's VOD
 * `main.m3u8` (the whole runtime, complete from the start), the init segment
 * and the segments are fetched around the playhead, one at a time, the short ones
 * of a re-encode two (OVERLAP).
 *
 * What Jellyfin does (measured on 12.1, 2026-10-07, and docs/ios/MEDIA-TEST.md):
 *   - the fragments carry ABSOLUTE timestamps (-copyts): a request for segment
 *     N far from the running job restarts ffmpeg at N, and its tfdt is that
 *     segment's playlist start (1801.8 s for segment 300 of a 6 s grid) — so a
 *     far seek needs no timestampOffset, it just asks for the segment there;
 *   - the first segment's AAC track starts at -1024 samples (a negative tfdt
 *     written as a huge unsigned one): Chrome 154 and Firefox 156 both read it
 *     as signed and buffer from 0;
 *   - a Dolby Vision copy may be tagged dvh1 (with dvvC) — Firefox rejects such
 *     an init segment ("Failed to open media") and desktop Chrome has no DV, so
 *     unless the browser takes the DV codec string the sample entry is renamed
 *     hvc1 (dvhe → hev1): profile 8 then plays as its HDR10/HLG/SDR base layer
 *     (decoders skip the RPU NAL units). Profile 5 never gets here without DV
 *     support: webProfile() only declares DOVI where dvh1.05 is playable.
 *   - after such a restart the playlist and the fragments can disagree: the
 *     playlist cuts on a global grid of keyframes (k × 6 s), ffmpeg cuts 6 s
 *     after wherever the job started. Restarted at a 4.004 s playlist segment
 *     (a long-GOP 4K DV file), every later fragment sat 2.0 s after its
 *     playlist slot. So each fetched segment's real start (its video tfdt) is
 *     written back into the playlist, shifting the segments after it the same
 *     way — segfeed.js decides what is buffered and what to fetch next from
 *     those times. And a seek onto a restarted job's first segment lands
 *     ~0.5 s before its first audio frame; segfeed.js steps over that (web only);
 *   - a segment request is held until ffmpeg has written it (seconds after a
 *     restart, longer for a 4K transcode), hence the long per-try deadline;
 *   - a request for the init segment starts a job at 0:00, whatever the position.
 *     Asked for first, as a player does, every resume waited for two jobs: that
 *     one, and the one the segment at the resume point then restarted. So that
 *     segment goes first; its job writes the same init segment, byte for byte
 *     (2026-12-29, resume → segment there: 4K HDR film 7.4 → 4.1 s, 1080p HEVC
 *     3.4 → 1.4 s, H.264 copy 1.3 → 0.7 s).
 *
 * Failures: a segment that fails on the network, times out, or answers 5xx /
 * 404 / 429 is retried after SEG_RETRY_MS; then the feed fails (onFail → the
 * player's error card, whose Retry starts a fresh PlaybackInfo). A far seek
 * drops what is still on its way for the old position. stop() ends the feed
 * and stops the server job (DELETE /Videos/ActiveEncodings), as the phone's
 * offline copies do — the player's Stopped report ends it too, this is the belt.
 *
 * Web-only: player.svelte.js imports it inside `__PHONE__ && __WEB__`. */
import { api, qs } from './api.js';
import { createSegFeeder, parsePlaylist, feedCanPlay } from './segfeed.js';

const SEG_RETRY_MS = [1000, 3000, 8000];
const SEG_TIMEOUT_MS = 20000;   // a try; under the player's 60 s "never started" card
const INIT_TIMEOUT_MS = 30000;

/* The TranscodeReasons our profile (tracks.js webProfile()) can raise that always
 * rule out a copy of the video (VideoCodecTagNotSupported doesn't: it is copied and
 * retagged). Two more depend: see streamUrl(). */
const RE_ENCODES = ['VideoCodecNotSupported', 'VideoProfileNotSupported', 'VideoLevelNotSupported', 'VideoBitDepthNotSupported', 'InterlacedVideoNotSupported', 'SubtitleCodecNotSupported'];
/* A start and a jump wait for one whole segment of a re-encode; Jellyfin's own are 3 s. */
const ENCODE_SEG_S = 1;
/* So short, a segment loses much of its time to its own round trip: on a line of
 * 25 Mbit/s and 60 ms the buffer held 10 s after 10 s of playing, with the next two
 * on their way as soon as one is here it holds 17 s. The first after a seek still
 * goes alone, or the one behind it could reach Jellyfin first and start the job
 * there. */
const OVERLAP = 2;

/* The usual picture size that covers the screen the window is on (full screen is
 * one key away), null above 1440p. A page zoomed out has a smaller
 * devicePixelRatio, and must not get a softer picture for it: at least 1. */
/** @returns {[number, number] | null} */
function screenBox() {
  const px = Math.max(screen.width, screen.height) * Math.max(1, devicePixelRatio);
  return px <= 1930 ? [1920, 1080] : px <= 2570 ? [2560, 1440] : null;   // 10 px for a scale's rounding
}

/* Jellyfin's stream URL, and for a video it re-encodes: short segments, and no
 * more pixels than the screen has (a quality cap brings its own box). A 4K HDR film
 * at 2560 × 1440 is encoded at 3.4× real time instead of 2.6×, and a jump in it
 * takes 3.2 s instead of 5.5 s. Only for a re-encode: with MaxWidth a wider file is
 * no longer copied (measured, a 4K AV1), and a restarted copy's sound can start
 * 0.5 s late, half of a 1 s segment. An HDR file may stay a copy on an HDR display,
 * and a file over the quality cap when only its sound is what is too much. */
/** @param {string} url @param {boolean} hdr the display is HDR @param {number} videoBitrate the file's, bit/s; 0: unknown
 * @returns {string} */
export function streamUrl(url, hdr, videoBitrate) {
  const q = new URL(url).searchParams;
  const why = (q.get('TranscodeReasons') || '').split(',');
  const encoded =
    why.some((r) => RE_ENCODES.includes(r)) ||
    (why.includes('VideoRangeTypeNotSupported') && !hdr) ||
    (why.includes('ContainerBitrateExceedsLimit') && videoBitrate > Number(q.get('VideoBitrate')));
  if (!encoded) return url;
  const box = q.has('MaxWidth') ? null : screenBox();
  return url + '&SegmentLength=' + ENCODE_SEG_S + (box ? '&MaxWidth=' + box[0] + '&MaxHeight=' + box[1] : '');
}

/* Sample entry fourccs in an init segment, in track order: 'hvc1', 'dvh1', 'avc1', 'mp4a'… */
/** @param {ArrayBuffer} buf @returns {string[]} */
export function sampleEntries(buf) {
  const b = new Uint8Array(buf);
  const out = [];
  for (let i = 4; i + 20 <= b.length; i++) {
    if (b[i] === 0x73 && b[i + 1] === 0x74 && b[i + 2] === 0x73 && b[i + 3] === 0x64) {   // 'stsd'
      out.push(String.fromCharCode(b[i + 16], b[i + 17], b[i + 18], b[i + 19]));
    }
  }
  return out;
}

/* A copy of the init segment with every Dolby Vision HEVC sample entry renamed
 * to its plain HEVC twin (dvh1 → hvc1, dvhe → hev1). */
/** @param {ArrayBuffer} buf @returns {ArrayBuffer} */
export function retagDv(buf) {
  const out = buf.slice(0);
  const b = new Uint8Array(out);
  for (let i = 4; i + 20 <= b.length; i++) {
    if (b[i] !== 0x73 || b[i + 1] !== 0x74 || b[i + 2] !== 0x73 || b[i + 3] !== 0x64) continue;
    const e = String.fromCharCode(b[i + 16], b[i + 17], b[i + 18], b[i + 19]);
    const to = e === 'dvh1' ? 'hvc1' : e === 'dvhe' ? 'hev1' : null;
    if (to) for (let k = 0; k < 4; k++) b[i + 16 + k] = to.charCodeAt(k);
  }
  return out;
}

/* The child boxes of [start, end): [type, body start, box end]. A malformed size ends the walk. */
/** @param {DataView} dv @param {number} start @param {number} end @returns {Array<[string, number, number]>} */
function kids(dv, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = dv.getUint32(p);
    const type = String.fromCharCode(dv.getUint8(p + 4), dv.getUint8(p + 5), dv.getUint8(p + 6), dv.getUint8(p + 7));
    let body = p + 8;
    if (size === 1 && p + 16 <= end) {
      size = Number(dv.getBigUint64(p + 8));
      body = p + 16;
    } else if (size === 0) size = end - p;
    if (size < 8 || p + size > end) break;
    out.push(/** @type {[string, number, number]} */ ([type, body, p + size]));
    p += size;
  }
  return out;
}

/** @param {DataView} dv @param {number} start @param {number} end @param {string} type */
const child = (dv, start, end, type) => kids(dv, start, end).find((k) => k[0] === type);

/* The tracks of an init segment: track_ID, timescale and whether it is video
 * (moov/trak: tkhd, mdia/mdhd, mdia/hdlr). */
/** @param {ArrayBuffer} buf @returns {Array<{ id: number, timescale: number, video: boolean }>} */
export function initTracks(buf) {
  const dv = new DataView(buf);
  const moov = child(dv, 0, dv.byteLength, 'moov');
  if (!moov) return [];
  const out = [];
  for (const [type, s, e] of kids(dv, moov[1], moov[2])) {
    if (type !== 'trak') continue;
    const tkhd = child(dv, s, e, 'tkhd');
    const mdia = child(dv, s, e, 'mdia');
    const mdhd = mdia && child(dv, mdia[1], mdia[2], 'mdhd');
    const hdlr = mdia && child(dv, mdia[1], mdia[2], 'hdlr');
    if (!tkhd || !mdhd) continue;
    const v1 = (/** @type {number} */ b) => (dv.getUint8(b) === 1 ? 16 : 8);
    out.push({
      id: dv.getUint32(tkhd[1] + 4 + v1(tkhd[1])),
      timescale: dv.getUint32(mdhd[1] + 4 + v1(mdhd[1])),
      video: !!hdlr && String.fromCharCode(dv.getUint8(hdlr[1] + 8), dv.getUint8(hdlr[1] + 9), dv.getUint8(hdlr[1] + 10), dv.getUint8(hdlr[1] + 11)) === 'vide'
    });
  }
  return out;
}

/* Where a media segment really starts, in seconds: the video track's tfdt
 * (moof/traf), read as signed (Jellyfin's first AAC fragment is negative).
 * null when it can't be read. */
/** @param {ArrayBuffer} buf @param {Array<{ id: number, timescale: number, video: boolean }>} tracks @returns {number | null} */
export function fragStart(buf, tracks) {
  try {
    const dv = new DataView(buf);
    const moof = child(dv, 0, dv.byteLength, 'moof');
    if (!moof) return null;
    for (const [type, s, e] of kids(dv, moof[1], moof[2])) {
      if (type !== 'traf') continue;
      const tfhd = child(dv, s, e, 'tfhd');
      const tfdt = child(dv, s, e, 'tfdt');
      if (!tfhd || !tfdt) continue;
      const tr = tracks.find((t) => t.id === dv.getUint32(tfhd[1] + 4));
      if (!tr || !tr.video || !tr.timescale) continue;
      const at = dv.getUint8(tfdt[1]) === 1 ? Number(dv.getBigInt64(tfdt[1] + 4)) : dv.getUint32(tfdt[1] + 4);
      return at / tr.timescale;
    }
  } catch {}
  return null;
}

/* Codec strings for a sample entry when the master playlist names none. */
/** @type {Record<string, string>} */
const ENTRY_CODEC = {
  avc1: 'avc1.640028', avc3: 'avc1.640028', hvc1: 'hvc1.2.4.L153.B0', hev1: 'hvc1.2.4.L153.B0',
  dvh1: 'hvc1.2.4.L153.B0', dvhe: 'hvc1.2.4.L153.B0', av01: 'av01.0.08M.10', vp09: 'vp09.00.10.08',
  mp4a: 'mp4a.40.2', 'ac-3': 'ac-3', 'ec-3': 'ec-3', Opus: 'opus', fLaC: 'flac'
};

/* The variants of a master playlist: each #EXT-X-STREAM-INF line and its URI. */
/** @param {string} master @returns {Array<{ inf: string, uri: string }>} */
export function variants(master) {
  const lines = master.split('\n').map((l) => l.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue;
    const uri = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
    if (uri) out.push({ inf: lines[i], uri });
  }
  return out;
}

/* Which variant to play. Jellyfin 12.1 lists the stream copy first — for an
 * HDR source even when the profile claimed no HDR (VIDEO-RANGE=PQ, reason
 * VideoRangeTypeNotSupported) — followed by tone-mapped SDR re-encodes (HEVC,
 * H.264). The copy, unless it is HDR on an SDR display: then the SDR H.264
 * one (h264_qsv is the NAS's cheapest encode), else any SDR one this browser
 * plays. */
/** @param {Array<{ inf: string, uri: string }>} vars @param {boolean} hdr the display is HDR @returns {number} */
export function chooseVariant(vars, hdr) {
  const range = (/** @type {number} */ i) => (vars[i].inf.match(/VIDEO-RANGE=([A-Z0-9]+)/) || [])[1] || 'SDR';
  if (hdr || !vars.length || range(0) === 'SDR') return 0;
  const sdr = vars.map((v, i) => i).filter((i) => range(i) === 'SDR' && feedCanPlay((vars[i].inf.match(/CODECS="([^"]+)"/) || [])[1] || ''));
  return sdr.find((i) => /CODECS="avc1/.test(vars[i].inf)) ?? sdr[0] ?? 0;
}

/* A variant (its STREAM-INF line) → what the SourceBuffer is opened with, and
 * whether the init segment must be retagged. A DV copy is offered as DV only
 * where the browser takes the SUPPLEMENTAL-CODECS one. */
/** @param {string} inf @param {string[]} entries @returns {{ codecs: string, retag: boolean }} */
export function pickCodecs(inf, entries) {
  const named = (inf.match(/CODECS="([^"]+)"/) || [])[1] || entries.map((e) => ENTRY_CODEC[e]).filter(Boolean).join(',');
  const supp = ((inf.match(/SUPPLEMENTAL-CODECS="([^"]+)"/) || [])[1] || '').split('/')[0];
  const [v = '', ...rest] = named.split(',');
  const audio = rest.length ? ',' + rest.join(',') : '';
  if (entries[0] !== 'dvh1' && entries[0] !== 'dvhe') return { codecs: named, retag: false };
  const dv = (/^dv/.test(v) ? v : supp || 'dvh1.08.06').replace(/^dvhe/, 'dvh1') + audio;
  if (feedCanPlay(dv)) return { codecs: dv, retag: false };
  return { codecs: (/^dv/.test(v) ? 'hvc1.2.4.L153.B0' : v) + audio, retag: true };
}

/* `opts.url`: Jellyfin's main.m3u8, absolute (cfg.server + TranscodingUrl with
 * master → main). Returns { url, managed, stop } like the other feeds. */
/** @param {VR.JfFeedOptions} opts @returns {VR.Feed} */
export function createJfFeed(opts) {
  const { position, jump, onFail, media } = opts;
  const url = streamUrl(opts.url, !!opts.hdr, opts.videoBitrate || 0);
  const overlap = url === opts.url ? 0 : OVERLAP;
  const retryMs = opts.retryMs || SEG_RETRY_MS;
  const q = new URL(url).searchParams;
  const deviceId = q.get('DeviceId') || q.get('deviceId') || '';
  const playSessionId = q.get('PlaySessionId') || '';
  let dead = false;
  /** @type {VR.HlsPlaylist} */
  let pl = { segs: [], complete: true };
  /** The playlist's own address, which its segments are relative to. */
  let base = url;
  /** @type {ArrayBuffer | null} */
  let init = null;
  /** @type {Array<{ id: number, timescale: number, video: boolean }>} */
  let tracks = [];
  /** Ends the playlists' requests. */
  const lists = new AbortController();
  /** Ends each of the others. @type {Set<() => void>} */
  const drops = new Set();
  /** The segments asked for, on their way or here, until the feeder has them.
   * @type {Map<VR.HlsSegment, { bytes: Promise<ArrayBuffer | null>, drop: () => void }>} */
  const asked = new Map();

  /** @param {string} msg @param {number} [status] @returns {VR.ApiError} */
  const fail = (msg, status) => {
    const e = /** @type {VR.ApiError} */ (new Error(msg));
    if (status) e.status = status;
    return e;
  };

  /* One GET with a deadline; the body as text or bytes. */
  /** @param {string} href @param {number} ms @param {AbortController} ac @param {boolean} [asText] */
  const get = async (href, ms, ac, asText) => {
    const t = setTimeout(() => ac.abort(), ms);
    try {
      const r = await fetch(href, { signal: ac.signal, cache: 'no-store' });
      if (!r.ok) throw fail('HTTP ' + r.status, r.status);
      return asText ? r.text() : r.arrayBuffer();
    } finally {
      clearTimeout(t);
    }
  };

  /* With retries: network trouble, a deadline, 5xx, 404 (the job went away —
   * asking again restarts it) and 429 are worth another try; 401/403 are not.
   * drop() ends it between two tries as well; its bytes are null then. */
  /** @param {string} name relative to the playlist @param {string} what @param {number} ms */
  const request = (name, what, ms) => {
    let dropped = dead;
    let ac = new AbortController();
    let wake = () => {};
    const drop = () => {
      dropped = true;
      ac.abort();
      wake();
    };
    const tries = async () => {
      for (let i = 0; !dropped; i++) {
        ac = new AbortController();
        try {
          return /** @type {ArrayBuffer} */ (await get(new URL(name, base).href, ms, ac));
        } catch (e) {
          if (dropped) break;
          const st = /** @type {VR.ApiError} */ (e).status || 0;
          const again = !st || st >= 500 || st === 404 || st === 429;
          if (!again || i >= retryMs.length) {
            throw fail('Jellyfin stopped sending the video (' + what + ': ' + (st ? 'HTTP ' + st : 'no answer') + ')', st);
          }
        }
        await /** @type {Promise<void>} */ (new Promise((res) => {
          const t = setTimeout(res, retryMs[i]);
          wake = () => {
            clearTimeout(t);
            res();
          };
        }));
      }
      return null;
    };
    drops.add(drop);
    return { bytes: tries().finally(() => drops.delete(drop)), drop };
  };

  /** @param {VR.HlsSegment} seg */
  const ask = (seg) => {
    let r = asked.get(seg);
    if (!r) {
      r = request(seg.name, 'segment ' + pl.segs.indexOf(seg), SEG_TIMEOUT_MS);
      asked.set(seg, r);
      // Failed before the feeder came for it: the network may be back by then.
      r.bytes.catch(() => asked.delete(seg));
    }
    return r.bytes;
  };
  /** @param {(seg: VR.HlsSegment) => boolean} moot */
  const forget = (moot) => {
    for (const [seg, r] of asked) {
      if (!moot(seg)) continue;
      r.drop();
      asked.delete(seg);
    }
  };

  /* A far seek: drop the segments on their way for the old position —
   * Jellyfin restarts its job wherever the next request points anyway. */
  const onSeeking = () => {
    const t = position();
    forget((seg) => t < seg.start - 30 || t > seg.end + 30);
  };
  if (media) media.addEventListener('seeking', onSeeking);

  const feeder = createSegFeeder({
    position,
    jump,
    media,
    bitrate: opts.bitrate,
    pollMs: 200,
    onFail,   // segfeed.js reports nothing once stopped
    async prepare() {
      const masterUrl = url.replace('/main.m3u8', '/master.m3u8');
      const [master, first] = await Promise.all([get(masterUrl, INIT_TIMEOUT_MS, lists, true).catch(() => ''), get(url, INIT_TIMEOUT_MS, lists, true)]);
      const vars = variants(/** @type {string} */ (master));
      const v = chooseVariant(vars, !!opts.hdr);
      if (v) base = new URL(vars[v].uri, masterUrl).href;
      const text = v ? await get(base, INIT_TIMEOUT_MS, lists, true) : first;
      const p = parsePlaylist(/** @type {string} */ (text));
      if (!p.segs.length || !p.init) throw fail('Jellyfin’s playlist is empty');
      pl = { segs: p.segs, complete: true };
      // past the first segment: the one there before the init segment (module comment)
      for (;;) {
        const seg = pl.segs.find((s) => s.end > position());
        if (!seg || seg === pl.segs[0] || (await ask(seg)) || dead) break;   // null: a seek made it moot, look again
      }
      const buf = await request(p.init, 'header', INIT_TIMEOUT_MS).bytes;
      if (!buf) return { codecs: '', duration: 0 };   // stopped meanwhile: the feeder is dead too
      const pick = pickCodecs(vars.length ? vars[v].inf : '', sampleEntries(buf));
      init = pick.retag ? retagDv(buf) : buf;
      tracks = initTracks(buf);
      return { codecs: pick.codecs, duration: pl.segs[pl.segs.length - 1].end };
    },
    playlist: async () => pl,
    fetchInit: async () => init,
    async fetchSeg(seg) {
      const i = pl.segs.indexOf(seg);
      const after = pl.segs.slice(i + 1, i + 1 + overlap);
      forget((s) => s !== seg && !after.includes(s));   // a short jump left them behind
      const buf = await ask(seg);
      asked.delete(seg);
      if (!buf) return null;
      after.forEach(ask);
      realign(seg, fragStart(buf, tracks));
      return buf;
    }
  });

  /* The segment really starts at `at`: move it there, and every segment after
   * it by as much (the job goes on cutting on its own grid); the one before
   * now ends where it starts. Each later fetch corrects itself again. */
  /** @param {VR.HlsSegment} seg @param {number | null} at */
  function realign(seg, at) {
    if (at == null || Math.abs(at - seg.start) < 0.1) return;
    const d = at - seg.start;
    const i = pl.segs.indexOf(seg);
    for (let j = i; j < pl.segs.length; j++) {
      pl.segs[j].start += d;
      pl.segs[j].end += d;
    }
    if (i > 0 && pl.segs[i - 1].start < seg.start) pl.segs[i - 1].end = seg.start;
  }

  return {
    url: feeder.url,
    managed: feeder.managed,
    stop() {
      if (dead) return;
      dead = true;
      if (media) media.removeEventListener('seeking', onSeeking);
      lists.abort();
      for (const drop of drops) drop();
      feeder.stop();
      if (playSessionId) {
        api('/Videos/ActiveEncodings' + qs({ deviceId, playSessionId }), { method: 'DELETE' }).catch(() => {});
      }
    }
  };
}
