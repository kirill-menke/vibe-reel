# Long-horizon (> 6 h) autonomous-run candidates — VibeReel repo

2026-10-02. Read-only analysis of `vibe-reel` at `585045f` (plus a read of `~/Documents/projects/vibe-spin`).
Estimates are wall-clock agent hours *with* parallel subagents. They are rough.

## What the repo gives an agent today (measured)

| Area | Size | Oracle that exists now |
|---|---|---|
| `src/lib` (shared TV + phone logic) | 33 modules, 7,952 LOC; `player.svelte.js` alone is 1,998 | none (no tests, no types: 0 `@param`/`@typedef` in `src/lib`) |
| `src/components` + `src/screens` (TV UI) | 30 files, 6,534 LOC + `style.css` 1,196 | `npx vite build` |
| `phone/src` (iOS PWA) | 18,657 LOC (js/svelte/css) | phone build, `phone/dev-chrome.sh` (desktop Chrome iPhone frame, real Jellyfin behind a dev proxy) |
| `backend/` reel-api (FastAPI) | 5,928 LOC Python, 26 routes in `app.py` + push routes; httpx clients built from env | none (two scraper HTML fixtures, no tests) |
| `search-eval/` (local only) | offline ranking eval over 4,393 labelled queries, 5,914 cached arr lookups | `node eval.mjs` (runs offline in seconds) |
| `tools/perf/` (local only) | CDP perf harness against the real TV | drop %, long tasks, raster flushes; needs the TV |

Facts checked on the way that change how a run can be verified:

- **The TV build is deterministic and strips comments.** Two `npx vite build --outDir <scratch>` runs gave
  the same `app.js` md5 (`838ec757…`), equal to the checked-in `dist/app.js`. The minified bundle has 0
  `/*` comments. So "TV stays byte-identical" (the phone rule) and "this change is comments/types only"
  can be checked by **md5**, which is stronger than the current `grep -c` rule.
- Phone build takes ~6 s. TV build takes a few seconds. Both are cheap enough to run inside a loop.
- `google-chrome`, `ffmpeg`, `ffprobe`, `yt-dlp`, `uv` and `python3` are on the machine. Node 22 has a global
  `WebSocket`, so a raw CDP driver needs no Puppeteer (`tools/perf/lib/cdp.mjs` already does this).
- Current search-eval numbers (shipped ranking, ALL): recall 75.5 %, @1 71.6 %, MRR 0.732, **@1 given
  present 94.8 %**. Ranking is close to its ceiling. **Recall is what's left**: typo kinds 52.6–56.8 %
  recall, movies 61.9 % vs shows 89.4 %.
- VibeSpin has drifted a long way since the split. Diff line counts reel↔spin: `api.js` 268, `focus.js`
  235, `Keys.svelte` 435, `TopNav` 212, `Splash` 143, `deploy.sh` 75. Spin's `api.js` has no fetch
  deadline. Spin has no `reconnect.js`, no `LoadError`, no `tv-ssh.sh` (WoL + ssh hardening) and no
  `decoded.js`.
- **UX-AUDIT.md's "Open" rows are mostly stale.** `App.svelte:665/676` already sets `inert` on the routes
  and the tab-bar host while a sheet or modal is up. `phone/src/styles/library.css` has no
  `padding-left/right` left. Still open: long-press-only actions (mirror them on detail pages) and px type
  in `home.css`/`player.css`. Each is under 1 h. **None of it is a long-run task.**
- The phone polish backlog (`docs/ios/polish/`): 63 done, **41 "⏳ later round"**, 5 "⏸ awaiting decision".
- reel-api has **no authentication** on its mutating routes (add, cancel, Get season, undo, push). The phone
  reaches it as `/ml` on the tailnet origin.
- `git status` showed `README.md` modified and `docs/readme/` untracked during this analysis. That is
  another session's work, not mine.

---

## Ranked candidates

Scoring (1–5 each): **S** = decomposable scope, **O** = oracle without a human, **R** = low risk to real
data, **D** = clear done, **H** = independence from hardware and people (5 = runs fully unattended).

### 1. reel-api test suite with mocked upstreams and synthetic media — S5 O4 R5 D5 H5

- **Work.** Add `pytest` + `respx` (or `httpx.MockTransport`) + `pytest-asyncio`. Tests would cover:
  - `arr.py` (778 LOC): lookup vote shaping, the dropped-last-word fallback, add, metadata shaping with
    stills and fanart, `_shape_queue`;
  - `charts.py`, `trending.py`: the IMDb GraphQL filters (release window, ★ ≥ 7.5 / ≥ 10k votes, top 1000);
  - `undo.py`: add/Get undo tokens and their expiry, the 409 for an imported title, season-pack cancel;
  - `push.py` (594): candidate detection, upgrade dedupe, the per-user sent list, news tick;
  - `qbittorrent.py`: the sequential-download flag flipping;
  - `collections.py`, `introdb.py`, `prowlarr.py`, `parse.py` (the scraper fixtures already exist);
  - `streaming.py` (Range at the download frontier, `NotReady` → 409), `livehls.py` (job lifecycle and
    restart), `trailers.py` (yt-dlp `-j` parsing, the codec string build `vp09.PP.LL.DD`, the LRU cache).
- **Media fixtures.** Generate them locally with `ffmpeg -f lavfi`: an MKV with 2–3 audio tracks, HEVC + AAC
  + AC-3, chapters. A "growing file" fixture writes it in chunks to simulate the frontier.
- **Why > 6 h.** About 20 modules, roughly 3–4k LOC of tests. Async background loops (push, livehls) need
  fake clocks. The subprocess paths (ffprobe, ffmpeg, yt-dlp) need real local runs plus fakes.
- **Oracle.**
  - The tests themselves, with coverage per module (target ≥ 80 % lines).
  - Mutation testing (`mutmut`) on the core modules, so the tests are known to bite.
  - **Mock fidelity:** validate recorded and mock payloads against the published Sonarr v4 / Radarr v5 /
    qBittorrent OpenAPI specs.
  - **Contract:** FastAPI's own `app.openapi()` against what `src/lib/medialib.js` reads. A small extractor
    lists the fields each client function uses.
- **Parallelise.** One subagent per module group (arr/charts/trending · undo/push · streaming/livehls/
  trailers · qbit/prowlarr/scraper), each in its own worktree. One agent owns `conftest.py` and fixtures
  first (wave 0).
- **Dependencies.** None. Never point it at the NAS. If real payload samples are wanted, have the user
  record them once with read-only GETs, then redact them.
- **Risks.** Tests that only freeze current behaviour, bugs included. Rule: report suspected bugs, don't
  "fix" them inside the test run. Async flakiness.
- **Estimate.** 10–16 h.

### 2. Vitest suite for shared `src/lib` logic (TV + phone) — S5 O4 R5 D5 H5

- **Work.** Add `vitest` + `happy-dom` (the Svelte plugin compiles `.svelte.js` runes) and define
  `__PHONE__` per project, so both branches get tests. Pure or near-pure targets:
  - `tracks.js` (638): `describeTracks`, `score`, `deviceProfile`, `phoneProfile`, `PHONE_CAP_BOX`;
  - `trackprefs.js`: `startTracks`, migration of the old shared key;
  - `segments.js`: `findMarkers`, `communityMarkers` and the rule "no intro from unnamed chapters";
  - `searchrank.js`, `format.js`, `homehide.js`;
  - `activity.svelte.js`: `pendingGroups`, `matchGroup`, `tileStatus`, `dlBar`;
  - `landed.svelte.js`: the feed diff and the retry schedule;
  - `segfeed.js`: `parsePlaylist`, the byte budget;
  - `trailerstream.js`: the midpoint-buffered rule, gap jumping and the 45 s/15 s window, against a fake
    `MediaSource`;
  - `api.js`: deadlines and `AbortError`, the SWR LRU (24 paths / 800 items), `holdReads`;
  - `player.svelte.js` pieces that run with fake timers and a fake `<video>`: the stall watchdog thresholds
    (2 s / 30 s / 60 s, the buffered-behind-playhead ≤ 30 s rule, the slow-link hint), Up Next windows,
    skip windows and `P.skipped`, scrub acceleration, the Stopped retry (3/10/30 s, 4xx final).
- **Fixtures.** Hand-built Jellyfin-shaped `MediaSources`: TrueHD vs DD+ Atmos, a commentary AC3 against
  DTS-HD (the Mad Men case), anime → Japanese, VobSub burn-in, PGS. CLAUDE.md documents almost every case
  as a known regression, which makes a ready list of test cases.
- **Why > 6 h.** About 15 modules. `player.svelte.js` alone needs a fake-video harness. 3–5k LOC of tests.
- **Oracle.**
  - Tests and coverage.
  - Mutation score with StrykerJS. It works with vitest and is the only real check on characterisation
    tests.
  - **`dist/app.js` md5 unchanged.** Adding tests must not move a byte, and the build is deterministic.
- **Parallelise.** Per module, in worktrees. Shared fixtures (a MediaSource factory, fake video, fake
  clock) come first, from one agent.
- **Dependencies.** None. `package.json` gains devDependencies; the user should OK that, it's trivial.
- **Risks.** Some modules have module-level side effects (localStorage reads at init, `window` listeners).
  Testing them may push toward small refactors, which would break byte-identity. Rule: no source edits in
  this task. Where a module can't be tested without one, list it for a follow-up.
- **Estimate.** 10–16 h.

### 3. Fake Jellyfin + reel-api server and a headless E2E harness for both apps — S4 O4 R5 D4 H4

- **Work.**
  - **Stateful fake server** (Node or Python), about 25 Jellyfin routes plus about 20 reel-api routes. The
    Jellyfin routes the client uses: `/Items`, `/Items/{id}`, `/Items/Latest`, `/Shows/NextUp`,
    `/Shows/{id}/Episodes|Seasons`, `/UserItems/Resume`, `/UserItems/{id}/UserData`, `/UserPlayedItems`,
    `/Sessions/Playing*`, `/MediaSegments`, `/Genres`, `/UserImage`, `/System/Info/Public`, `AuthenticateByName`,
    `QuickConnect`, and Trickplay/Images as static files. Writes change in-memory state only.
  - **Seed data:** synthetic but realistic (CC0 posters, generated `ffmpeg` test clips), or one read-only
    recording run, redacted.
  - **TV harness:** the `vite dev` TV app at 1920×1080 in headless Chrome, driven by CDP
    `Input.dispatchKeyEvent` (arrows / Enter / Esc ≈ D-pad / OK / Back).
  - **Phone harness:** the phone app through the existing `__frame`, or plain mobile emulation.
- **Scenarios plus an invariant crawler.** A BFS over D-pad moves on every screen, checking that:
  - focus never lands on `<body>`;
  - every focusable has `class="focus"|"opt"` and a `data-focus` key;
  - `data-focus` is unique within the active scope;
  - Back always reaches a parent;
  - the console shows no errors.

  The flows to cover: Home → Library sort/filter → Detail → Person; Search keyboard → Browse chart →
  LookupDetail; PendingDetail with a fake activity feed; LoadError retry with Fetch interception;
  account switch.
- **Why > 6 h.** The server, the seed data, two harnesses and around 30 scenarios.
- **Oracle.** Assertions, invariants and screenshot baselines. The fake server can validate every request
  against **Jellyfin 12.1's own OpenAPI spec**. That catches the class of breakage CLAUDE.md lists from
  upgrades: `X-Emby-Authorization`, `api_key` vs `ApiKey`, `/Users/{id}/Images` and `/Users/{uid}/PlayedItems`
  gone.
- **Value.** It turns every later UI task (5, 7, 8, 10, 12) into something verifiable without a human.
  It also removes the watch-state risk of testing against the real server: as I understand CLAUDE.md, the
  phone dev guard blocks only playback reports, not other writes.
- **Parallelise.** One agent on the server and schema, one on the TV harness, one on the phone harness.
  Scenario authors per screen come after.
- **Dependencies.** Fetching the 12.1 OpenAPI spec (a public file; the NAS server also serves it). An
  optional one-time recording against the real server needs the user's OK.
- **Risks.**
  - **Data fidelity.** Hand-made items miss fields the UI reads. Mitigation: schema validation plus a
    "fields read" extractor.
  - **Unique keys may be intentionally violated.** CLAUDE.md says Home's rails share `tile-<id>` keys, so
    the crawler needs a scoped rule or an allowlist.
  - Video playback won't run meaningfully in desktop Chrome (MKV/HEVC). The player is tested only up to the
    loading card or with WebM test clips.
- **Estimate.** 14–22 h.

### 4. JSDoc types + `svelte-check`/`tsc --checkJs` to zero errors — S5 O5 R5 D5 H5

- **Work.**
  - Add `typescript` and `svelte-check`, and a `jsconfig.json` with `checkJs`.
  - Write `@typedef`s for the Jellyfin types the app uses (BaseItem, MediaSource, MediaStream, UserData)
    and the reel-api payloads.
  - Type the `S`/`P`/`R` state objects, the `focus.js` API and the props of 150 components (`$props()` with
    JSDoc).
  - Fix or annotate every error, all 153 files and about 30.6k LOC.
- **Why > 6 h.** It is file-by-file grind across 150+ files, plus the shared typedef design.
- **Oracle.**
  - `svelte-check --fail-on-warnings` reaching 0.
  - **Both bundles byte-identical.** TV `app.js`/`style.css` md5 unchanged, and the phone hashed asset names
    unchanged. Only comments, type-only files and config change, and the TV build is deterministic.
  - Any real bug the checker finds becomes a separate, reviewed change outside the byte-identity rule.
- **Parallelise.** Typedefs and the shared state first (one agent, wave 0). Then lanes by directory: `src/lib`,
  TV components, TV screens, `phone/src/lib`, phone screens/sheets/player.
- **Dependencies.** None. DevDependencies need an OK.
- **Risks.** Low. Some patterns are awkward to type: the `__PHONE__` redirects of `nav`/`focus`/`lifecycle`
  in the phone Vite config need path mapping in `jsconfig`, and the runes in `.svelte.js` need care. The
  temptation to "fix" code breaks byte-identity, so keep two commit streams.
- **Estimate.** 10–18 h.

### 5. Search recall: typo- and movie-tolerant lookup, scored on `search-eval` — S3 O5 R4 D5 H4

- **Work.** The ranking is near its ceiling (@1 given present 94.8 %); the misses are recall, where
  Sonarr/Radarr never return the target. Options:
  - query rewriting in reel-api (`arr.py` lookup): a local title index built from IMDb `title.basics`
    (already in `search-eval/data`) with trigram / Damerau-Levenshtein spell correction;
  - lookups for the top-k corrected titles merged;
  - phonetic keys; numeral and article variants.
- **Mirror and split.** `search-eval/sim.mjs` mirrors the backend pipeline, so mirror the change there.
  Add a hold-out split (not only Top 250) so it doesn't overfit.
- **Why > 6 h.** Index design and memory budget on the NAS, many variants, eval and tune loops, and backend
  plus sim parity.
- **Oracle.** `node eval.mjs`: recall, @1, @3, MRR per kind against the current numbers (typo recall
  ~53–57 %, movies 61.9 %). `guards.mjs` for regressions. A latency budget per query.
- **Parallelise.** Variant search across subagents (spell-correct, phonetic, n-gram, LLM-free heuristics),
  each scored on the same cached data.
- **Dependencies.**
  - **New query strings need new arr lookups.** `run-fetch.sh` ssh-tunnels to the NAS. These are read-only
    GETs (they hit Sonarr/Radarr → SkyHook/TMDB), and the user must allow them.
  - With the "correct to an exact title" design, the cached exact-title lookups (97.6 % recall) cover most
    of it offline.
  - Shipping needs a NAS rebuild by the user.
- **Risks.** Overfitting to Top 250. The index size on the NAS. Third-party rate limits during fetch.
- **Estimate.** 8–14 h.

### 6. Port VibeReel's post-split fixes to VibeSpin — S4 O3 R4 D4 H3

- **Work.** Work through every CLAUDE.md fix that touches the shared engine:
  - `api()` deadlines and `AbortError` handling;
  - guarded localStorage;
  - `reconnect.js` + `LoadError`;
  - the lifecycle focus repair, the boot-hang guards and the hard splash deadline;
  - `focus.js` glide, `jumpScroll` and auto-repeat coalescing;
  - the `decoded.js` backdrop decode;
  - the marquee loop limit;
  - deploy hardening: `tv-ssh.sh` WoL, stage + swap, md5 of both files, exit codes, `</dev/null` on luna,
    stale-IPK cleanup.

  The per-file diff counts are above. Optionally, write a "shared-engine manifest" so future fixes are
  tracked.
- **Why > 6 h.** About 10 files with 40–435 diff lines each. Every hunk needs a judgement call: shared fix
  or app-specific divergence.
- **Oracle.** Spin's build; Spin in desktop Chrome (D-pad via arrows) against the fake server from
  candidate 3; a diff-review checklist. **The final check is on the TV.**
- **Parallelise.** Per file pair.
- **Dependencies.**
  - The fake server from candidate 3. Music playback in desktop Chrome against the real server would
    write play counts, so it must not run there.
  - A TV deploy for final acceptance.
- **Risks.** Porting a TV-video-specific fix into a music app. A separate repo, so a commit policy is
  needed.
- **Estimate.** 6–10 h. Extracting a shared package instead is in the bad-fit list.

### 7. VobSub on the client via libbitsub (Jellyfin 12.1 `.mks` extraction) — S3 O4 R4 D4 H2

- **Work.**
  - `{Format:'vobsub', Container:'mks', Method:'External'}` in `SubtitleProfiles`.
  - A hand-built `…/Subtitles/{i}/0/Stream.mks` URL.
  - libbitsub `VobSubRenderer` on a canvas, beside the PGS path, with burn-in kept for `dvbsub`.
  - Packaging: libbitsub is Rust/wasm. The `.wasm` must ship in the IPK, and `deploy.sh`'s md5 check covers
    only `app.js`/`style.css`, so either inline it or extend the check. Lazy loading like `lazy-libpgs`.
  - The audio/sub menu logic and `trackprefs` (burn-in bit) need updating.
- **Why > 6 h.** Integration, packaging, the track-pref semantics, the phone path (whose subtitles ride
  outside the HLS).
- **Oracle.** **Golden frames.** `ffmpeg` can encode `dvd_subtitle` from an SRT into an MKV, and can also
  render reference frames. Compare libbitsub's canvas output in headless Chrome against those PNGs at given
  timestamps.
- **Dependencies.**
  - **Jellyfin's `.mks` extraction** needs the server: a read-only GET, but real. A local Jellyfin in a
    container could stand in.
  - The **TV has the final word** on timing, scaling and the hardware video plane.
  - Is there any VobSub title in the library? I couldn't check.
- **Risks.** The wasm size against cold-start (the `lazy-libpgs` work cut 16 ms; a big wasm could undo
  that). Timing drift against the hardware plane. `DeliveryUrl` is wrong upstream.
- **Estimate.** 8–12 h, plus a human/TV check.

### 8. TV perf rounds with `tools/perf` (more screens, one long unattended loop) — S4 O5 R4 D4 H2

- **Work.** Benches over the remaining hot paths: Library grids at depth (paging), SeriesDetail episode
  lists, PendingDetail with live activity, Search typing, the Splash → Home handoff, `app.js` read twice
  (the untested `crossorigin` idea, with a safe fallback), idle CPU audits (always-running animations).
  Apply the CLAUDE.md rules (layers, idle-time DOM, decode-before-src) and A/B in ABBA order.
- **Why > 6 h.** Previous rounds ran up to round 13 and each takes hours. Many screens.
- **Oracle.** `perf.mjs bench`: drop %, long tasks, raster flushes, press → frame. `rate` gates validity.
  Both are fully machine-readable.
- **Dependencies.**
  - **The TV must be on and free.** Other sessions drive it, and someone may be watching.
  - Each round ends in `deploy.sh` (the user's loop rule).
  - Watch-state restore if anything plays.
  - Never kprobe the OSD vsync path.
- **Risks.** The rate state (48/50 Hz) invalidates runs. Measuring noise. User presence. Only fit for a
  night window the user grants.
- **Estimate.** 8–20 h, open-ended.

### 9. Phone polish backlog, the 41 "⏳ later round" items — S5 O2 R5 D3 H2

- **Work.** PLY-12…20, NAV-06/10/12/15, DET-07/08/13/15–18, LIB-05/08/09, SRCH-05/06, PWA-11…16, MOT-11/16/17/18.
  Each already has Files / Change / Verify and a lane plan (`docs/ios/polish/README.md`).
- **Why > 6 h.** 41 items at 0.5–2 h each.
- **Oracle.** Only partial:
  - the headless-Chrome probes in each item's Verify (WAAPI keyframes, timings, computed styles);
  - both builds;
  - TV `app.js` md5 unchanged.

  Most of these are *feel* items (springs, morphs, haptics), and many Verify lines say "📱 iPhone only".
- **Dependencies.** The iPhone and the user's taste. `NAV-07`/`NAV-11` are explicitly gated on an
  on-device busy-loop check.
- **Risks.** Motion work that looks right in Chrome and wrong on iOS 26. Already-rejected ideas
  ("Considered and rejected" lists).
- **Estimate.** 15–25 h, but only about half can be signed off unattended.

### 10. Break up `player.svelte.js` (1,998 LOC) into testable units — S3 O3 R3 D3 H2

- **Work.** Split it into modules: the stall watchdog as a pure state machine; Up Next and skip windows;
  scrub; Stopped retry/reporting; subtitles (text/PGS); picture-mode client; trailer/pending/feed starts.
  Keep `P` as the reactive façade.
- **Why > 6 h.** It is the riskiest file in the repo: playback, reporting and three stream modes.
- **Oracle.** Candidate 2's tests, written first against the current file, then kept green. Both builds.
  The fake-server E2E up to the loading card.
- **Dependencies.** **Real playback, HDR, audio passthrough and the stall behaviour only verify on the TV.**
  The phone's HLS behaviour only verifies on the iPhone.
- **Risks.** A regression in watch-state reporting can corrupt the user's resume points. Byte-identity is
  lost by design.
- **Estimate.** 10–16 h, after candidates 2 and 3.

### 11. reel-api authentication + hardening — S3 O4 R3 D4 H3

- **Work.**
  - Require a Jellyfin token (validated against `/Users/Me`, cached) on mutating routes and on the stream,
    probe and live HLS routes. Optionally on all routes.
  - Request-size, rate and path limits. Audit the subprocess arguments built from user input (trailer key,
    gid).
  - Client changes in `medialib.js`, `push.js` and `sw.js`. It is shared code, so the TV path changes.
- **Why > 6 h.** It touches about 30 routes and three clients, and it needs a migration story (old TV build
  against new backend).
- **Oracle.** Candidate 1's tests extended with authorisation matrices. Strix/OWASP-style probing against a
  local instance.
- **Dependencies.** A user decision (it changes the contract). A NAS rebuild and a TV + phone deploy to ship.
- **Estimate.** 6–10 h.

### 12. German localisation (i18n) for TV and phone — S4 O3 R5 D3 H2

- **Work.** Extract several hundred user-facing strings (toasts, `errText`, status words, Settings copy,
  plural/time formats — `format.js` hard-codes `MON`), with a message catalogue and locale selection.
- **Oracle.** A lint for leftover literal strings in templates. Screenshot overflow checks: the TV is a
  fixed 1920×1080 layout and German runs ~30 % longer; phone checks at 124 % text. Both builds.
- **Dependencies.** **A user decision** (is it wanted at all?). Translation quality needs a native reader
  (the user).
- **Estimate.** 10–15 h.

### 13. API-conformance checker (Jellyfin / Sonarr / Radarr OpenAPI) — S2 O5 R5 D5 H5

- **Work.** Statically extract every route, query param and response field the clients use and diff them
  against the specs. Run it before each server upgrade.
- **Size.** It is smaller (4–7 h) and best folded into candidate 3 (request validation) and candidate 1
  (mock validation). On its own it is **borderline < 6 h**.

---

## Big-looking but BAD fits for an unattended run

- **Anything decoder-, HDR-, DV-, Atmos- or picture-mode-related** (the audio default scoring in practice,
  the DV profile handling, the dimension-scoped picture modes, `refresh60`). The truth is the TV's panel
  and the user's AV receiver. A browser can't show it, and CDP traces can't judge picture or sound.
- **iPhone-only behaviour.** PiP, Web Push delivery, the icon badge, Dynamic Type, VoiceOver, haptics,
  launch images, the iOS 26 status bar, the NAV-07 busy-loop check, and the phone perf items that
  `ARCHITECTURE.md` lists as unmeasured (DetailHero parallax, `content-visibility`, zoom `clip-path`).
  There is no device in the loop, and desktop Chrome lies about all of these.
- **The 120 Hz UI.** The user uninstalled it. It depends on exact firmware libraries, and a wrong kprobe
  already crashed the TV. That is unacceptable risk unattended.
- **Shared package for VibeReel + VibeSpin.** It is cross-repo, breaks TV byte-identity in both apps, needs
  TV acceptance for two apps, and the CLAUDE.md "share by copy" decision would have to be reopened first.
  Do candidate 6 instead.
- **Real-data mutations.** Add to library, Get season, cancel grab, mark played, hide from Home, Up Next
  roll-on, offline-sync UserData. CLAUDE.md forbids running them unstubbed, so they are only fine against
  candidate 3's fake server.
- **NAS / arr operations.** Indexer fixes (the 1337x mirror), Intro Skipper plugin versions, Nix rebuilds,
  Jellyfin library options. This is production infrastructure with no rollback oracle.
- **The "⏸ awaiting decision" items** (SRCH-04, HOME-14, DET-14, SHT-04, DL-03, the NAV-04 duration, the
  SET-01 signature). They are blocked on the user, not on work.
- **UX-AUDIT.md's "Open" rows.** They are mostly already done in code (see the facts above). The rest are
  under 1 h each. Update the doc instead.
- **A generic "find bugs across the codebase" run** with no oracle. It produces unverifiable claims. Do it
  only as part of candidates 1, 2 and 4, where every suspected bug comes with a failing test or a type
  error.
- **Restyling `style.css` into scoped component CSS.** CLAUDE.md marks it non-negotiable, and the perf
  findings depend on the global layer rules.

## Suggested order

1. **Oracle-building first, in parallel and fully unattended:**
   - candidate 1 (backend tests);
   - candidate 2 (`src/lib` tests);
   - candidate 4 (types, byte-identical);
   - candidate 3 (fake server + E2E).

   Together that is roughly 45–70 agent hours, at about 4 lanes at once.
2. **Then the feature and refactor work** those oracles unlock: 5 (search recall), 6 (VibeSpin port),
   7 (VobSub), 10 (player split), 11 (auth).
3. **Hardware-gated work** only in windows the user grants: 8 (TV perf) and 9 (phone polish), with the
   iPhone or TV sign-off batched at the end.
