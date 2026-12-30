# VibeReel Phone (iPhone PWA) — architecture contract

This is the coordination contract for everyone building the phone app. Read it fully before
touching code. If you must change a contract here, edit this file in the same change and say so
in your report.

Design source: `docs/ios/vibereel-iphone/` (`SPEC.md`, `tokens.css`, `components.css`,
`screens/*.html`, `icons/*.svg`) for structure, wording and behaviour. How it looks was redrawn on
2026-12-26 and lies on top of it in one file: read "The look" below before touching a colour, a hero
or a bar.
Project conventions: the TV app's `src/lib` (api(), the async/epoch patterns, the player engine).

## Decisions already made (don't reopen)

- **Playback on iPhone = Jellyfin HLS remux** (fMP4): video stream copied, audio copied when
  Safari can take it (AAC, AC3, E-AC3, FLAC, ALAC, MP3, Opus), otherwise converted by Jellyfin
  (TrueHD/DTS → E-AC3 or AAC). VobSub/DVB still burn in (then video is transcoded — as on TV).
  The TV's no-transcode device profile is untouched. The *Streaming quality* cap (Settings and
  the player's Quality picker: Original / 8 / 4 Mbit/s) is kept per network, at home and away
  (`lib/net.svelte.js`, shared with the web: the server's `/net.json` says which; without a pick
  Original at home, 8 Mbit/s away). It makes Jellyfin re-encode files above it:
  H.264 boxed to 1080p / 720p, HDR tone-mapped to SDR, AAC stereo at 4 Mbit/s
  (`PHONE_CAP_BOX` in `tracks.js`; measured in `MEDIA-TEST.md` → "Quality cap").
- **Hosting**: https://reel.kirill.es, the address it shares with the web build
  (`docs/web/ARCHITECTURE.md` → "Hosting"), and an HTTPS origin on the NAS via `tailscale serve` —
  **https://nas.&lt;tailnet&gt;.ts.net:9443/**. To an iPhone these are two apps.
  (optional LAN http fallback, no service worker there; deploy: `phone/deploy.sh`;
  details and the tested iOS device profile: `docs/ios/MEDIA-TEST.md`):
  `/` → the built PWA (`phone/dist`), `/jf` → Jellyfin `127.0.0.1:8096`, `/ml` → reel-api
  `127.0.0.1:8790` (path prefix stripped by the proxy). So on the phone
  `cfg.server = location.origin + '/jf'`, `cfg.medialib = location.origin + '/ml'`.
  Dev: Vite proxies `/jf` → `VITE_JELLYFIN_URL` and `/ml` → `VITE_MEDIALIB_URL` (repo-root `.env.local`).
  Jellyfin returns root-relative URLs (e.g. `TranscodingUrl`) — always prefix with `cfg.server`.
- **Custom player**, not the native fullscreen one (PGS canvas, skip chip, Up Next, trickplay).
  AirPlay via the `<video>` element's WebKit API. No Picture in Picture: iOS refuses it to a
  Home Screen web app, so the player has no button for it and backgrounding pauses.
- **Same repo, shared `src/lib`**. The phone app lives in `phone/` and imports the TV's
  framework-free logic directly. It does **not** use `focus.js`, `Keys.svelte`, `lifecycle.js`,
  the picture-mode service, `Splash`, or any TV component/screen.
- **Undo / cancel** (reel-api endpoints added 2026-09-30): Undo after adding a title
  (`addToLibrary` → `undoAdd`, `mlLibraryUndo` with the add's token), Undo after *Get* in the bell
  (`getSeason` → `undoGetSeason`, `mlSeasonSearchUndo`) — both only `if (__PHONE__)`, the TV has no
  undo there — and *Cancel download* (`src/lib/cancel.svelte.js`, `mlCancelDownload`): long-press
  a downloading/queued episode row (SeriesDetail, PendingDetail), a pending tile (Library, Home) or
  PendingDetail's *Cancel* action → confirm menu. A torrent goes as a whole (a season pack is
  every episode in it); the confirm says so.
  **Owner-only since 2026-10-05** (run/design.md §5, §7.5): reel-api lets a normal user cancel
  and undo only what they added (a title, or a season they asked for — "Get"); an admin
  (Jellyfin's `Policy.IsAdministrator`) everything. Activity items carry `mine` / `can_cancel`;
  every Cancel affordance is gated on `canCancelGroup(g)` (a title) / `canCancelPack(it)` (an
  episode row: its whole torrent, since a pack goes whole) (cancel.svelte.js; a missing field
  = an older backend = allowed as before) — the pending tile keeps only *Open*, PendingDetail
  drops its *Cancel* action, rows lose their long-press. Undo tokens are per
  requester; a 403 `not_owner` toasts the server's sentence (`errText`).
- **New seasons on the show's page** (2026-11-27, phone and web): SeriesDetail appends one dim
  season pill per news item of the show that has neither a Jellyfin season nor a queue-only
  pill (`newsSeasons()` in `components/detail/detail.js`; last in the bar, so a feed answering
  late moves no pill). Selected (`pidx` = its number, as for a queue-only season), a StateMessage
  stands in place of the episode rows: an aired season offers *Get season N* (`getSeason`, the
  bell's states and Undo toast), an upcoming one says when it premieres and has no button. Once
  a grab is in the activity feed the queue-only pill of the same number takes over.
- **The next unaired episode on the show's page** (2026-11-28, phone and web): a season's list
  ends with one dimmed row for the show's next episode that has not aired, "Airs 3 Dec 2026"
  ("Airs today" on the day): an EpisodeRow in the queued look without `onclick` or
  `onlongpress`, so no tap, no Tab stop and no ⋯; a row with neither handler has no button
  role and no `aria-disabled` (it is read as text), and `lib/press.js` skips it
  (`div.episode:not([role])`; the player's Up Next row, a `<button class="episode">`, keeps
  its press: `test/phone/press.test.js`).
  `nextAiring()` in `components/detail/detail.js`
  picks it from `mlMetadata('tv', <tvdb>).episodes`: the lowest season ≥ 1 and episode with a
  date-only `air_date` of today or later (compared as local `YYYY-MM-DD` strings; `localDay()`,
  read at mount, by every `refreshAll()` and when the document becomes visible again) and no
  file. One row, in its own season only, and never an episode that aired and is missing.
  SeriesDetail asks for the metadata once, when the show has a download pending (as before, for
  the queue rows' titles and stills) or `series.Status === 'Continuing'`; an ended show's page
  makes no such request. The row is left out when the list already has that episode (in the
  library or the queue). A running show the viewer has watched to the end opens its head with an
  eyebrow line above the title (`.detail__eyebrow--held`, one `.badge` high, rendered from the
  first paint for `Status === 'Continuing'` and the series played, so nothing moves when the
  date arrives): empty until, with no download pending, the clock badge "Next episode airs
  3 Dec 2026" shows there ("… airs today"; `airsNext`, `airDay()`), on both clients. A running
  show with an episode left to watch has no such line, and its title sits where an ended
  show's does; marking the whole show watched on the page adds the line. The line also stays
  empty while Sonarr lists an episode that aired, has no file and comes after the library's
  last episode
  (`airedMissing()`): between an episode airing and its download starting, that one is
  the viewer's next, not the dated one after it. The library's last episode is the later of
  the last one Sonarr has a file for and the last season's episode count taken as a number
  (the count alone falls short when that season has a gap, and the gap would keep the line
  empty for good). With nothing left to play the page opens on
  Season 1, and the caught-up viewer reads the date without picking the last season; the meta
  line has no room for it at 393 pt. When the episode the gold
  button starts is already watched (every episode is), it reads "Play again S1 · E1" on both
  clients (polish DET-16), so it is not taken for something new. Tests:
  `test/phone/detail.airing.test.js`, `53-phone-detail`, `5e-phone-season`, `5k-phone-airing`,
  `8c-web-airing`.
- **More Like This on the show's page** (2026-11-27, phone and web): SeriesDetail ends, under
  the cast, with the same rail as MovieDetail: up to 12 library shows from
  `/Items/<seriesId>/Similar` (no Fields), asked once at mount beside the seasons and the
  next-up episode. An empty answer or a failed request leaves the rail out; a tile opens that
  show (`openItem`). Tests: `53-phone-detail`, `85-web-similar`.
- **My library** (run/design.md §7, route `mylibrary`, `screens/MyLibrary.svelte` +
  `styles/mylibrary.css`, glue `lib/mylib.js`): what the signed-in user added and their quota
  (normal users: ≤ 10 movies + 10 series owned at once, server config) from reel-api
  `GET /api/me` through the shared `src/lib/me.svelte.js` (`ME`, `refreshMe`, `quotaFull`,
  `quotaSummary`, `titleStatus`, `deleteTitle`). Entry points: the Accounts sheet (row above
  Settings; Settings itself has no My library row), shown only once `/api/me` answered with the
  summary as its sub line, and LookupDetail's "Quota full (10/10 movies)" button. The screen:
  a bar per kind ("3 of 10", "· full") or "Admin · No limit", then the user's titles (status
  live from the activity feed; a title in the library that the signed-in user has watched reads
  "In your library · Watched", a show only with no episode left: their own play state from
  Chart's `libIndex(kind, true)`, one light `/Items` list per kind that has such a title, read
  each time the page comes to the top; a failed read leaves the plain line), tap =
  `lookupOpener`, trash = `askDelete` (action sheet:
  Delete / Keep) → the title **and its files** leave the server. One `/api/me` 2 s after boot
  (`meAtBoot`), so the tiles' quick "+" at the quota toasts without a request; the screen asks
  again when it comes to the top (10 s) and when a title's download leaves the feed. Against a
  reel-api without `/api/me` (404): no rows, no client-side quota check, never asked again. Everything else in SPEC.md is in scope, including
  the settings (they already exist in `src/lib/settings.svelte.js`: `autoplayNext`,
  `autoSkipIntro`, `autoSkipRecap`, `subMode`, `audioLang`, `subLang`, `subSize`). `subSize` is
  set only in the player's Subtitles panel (Size − / +, shown while a subtitle that is not burned
  in is on, so the change is seen at once); Settings has no Size row.
- **Timings follow the engine, not the mock**: stall ring 2 s, "Buffering…" +3 s, stall card 30 s,
  Up Next in the last 20 s when there is no credits marker.
- **Up Next asks "Still watching?"** (a departure from SPEC.md line 203, "auto-plays unless
  Autoplay is off"): after two episodes in a row that the countdown started by itself with
  nobody touching the player, the third one's card holds: eyebrow "Still watching?", no ring
  sweep, no roll-on at the go or at the end of the file (the video stops on its last frame, as
  with Autoplay off). Play now goes on and starts the count over. Presence is
  `playerTouched()` (`src/lib/player.svelte.js`, inside `__PHONE__`): any pointerdown on the
  player (also while locked), a key, a lock-screen / Control Centre control. A touch while the
  card holds does not start the countdown under the finger; a seek back before the credits
  releases the hold. `upNextHeld()` is the card's reactive reader. While the card holds, the
  lock screen's Now Playing (Media Session, `Player.svelte`) reads "Still watching?" over
  "Next: E4 · Title" ("Next: S2 · E1 · Title" across a season finale, as the portrait Up Next
  row names it), and once the file has ended its Play is the card's Play now: over AirPlay
  with the iPhone locked the TV shows only the last frame, and the lock screen is the one place
  that can say why. No setting: "Autoplay next
  episode" stays the only control, and its group's footer says when Up Next asks. That is the
  whole footer: the mock's "Up Next counts down for 10 seconds before it plays."
  (screens/11-settings.html) is gone, the card shows its own countdown.
- **Episodes in the player**: for an episode the player has an "Episodes" chip (portrait:
  last in the chip row; landscape: in the bottom row after Chapters) that opens the playing
  episode's season in ChapterPanel's shell (`player/EpisodePanel.svelte`, `P.panel ===
  'episodes'`): a bottom sheet in portrait, the narrow side panel in landscape. Rows are text
  only (number · title, runtime, "Now playing" / "Watched"): stills and synopses of unwatched
  episodes spoil. Only episodes with a file are asked for (`IsMissing=false`), so every row
  plays. A tap on another row is `P.next = ep; playNext(true)` (the stop is reported where it
  is, the loading card shows the one picked, and it counts as a touch for "Still watching?");
  a tap on the playing row closes the list. No chip for a trailer, nor with `P.pending` (a
  file still downloading, a saved copy without the server). On a show with more than one
  season (`/Shows/{id}/Seasons`, `IsMissing=false`, asked once per show) the heading is a
  button (`.epseason`, a 44 pt hit box around the text): it swaps the rows for the seasons as
  a radiogroup, the listed one ticked and "Now playing" under the one that plays, and a
  season picked there is listed in the same panel; a second tap on the heading goes back. A
  pill row like the show page's would cost a permanent row in a 393 pt high panel. One
  season, or seasons that did not load: the plain heading. The portrait sheet's body keeps
  the height it had at the first swap (`min-height`), so the heading stays under the finger.
  A list that failed to load offers Retry. The lists are kept, by season, while the same
  episode plays. The web has its own panel (`web/src/player/EpisodePanel.svelte`); the two
  share no code. The chip's icon is drawn inline in Player.svelte: the design's set has none.
- **Lock** is an icon button ("Lock controls") in the video's tools in both orientations
  (portrait: `.pport__tools`, beside AirPlay). It was a sixth chip under the portrait video
  and wrapped the chip row to three lines at 393 pt.
- **Playback speed**: for a film or an episode (never a trailer) the video's tools start with
  a round glass button that shows the speed ("1×", `.pspeed` in `styles/player-phone.css`:
  `.iconbtn` as wide as its text needs at +24 %), in both orientations before AirPlay and
  Lock. A tap opens `P.panel = 'speed'` (`player/SpeedPanel.svelte`, ChapterPanel's shell: a
  bottom sheet upright, the narrow side panel sideways) with `SPEEDS` of `src/lib/speed.js`
  (0.5×, 0.75×, Normal, 1.25×, 1.5×, the web's list) as a radiogroup; a pick applies and
  closes. Player.svelte's `rate` is written to the video's `playbackRate` and
  `defaultPlaybackRate` (a new source, as the next episode, a quality or audio switch or the
  next saved copy loads, starts at the default) and follows `ratechange`. It holds while the
  player is open and is Normal again on every open: nothing is stored and there is no
  setting (Netflix's cap and reset after the 2019 directors' backlash). The lock screen's
  position state runs at `rate`, sent at once when it changes. No gesture (polish/player.md
  rejects hold-for-2×). `e2e/scenarios/5n-phone-speed.test.mjs`,
  `test/phone/player.lockscreen.test.js`.
- **Time left or when it ends**: the scrubber's right-hand label (`player/Scrubber.svelte`) is
  a button. A tap swaps "−23:02" for the time of day it ends at the playing speed ("ends
  22:41", 24-hour, `endClock` of `src/lib/speed.js`, which the web's clock uses too) and back;
  the choice is kept in `localStorage['reel.endTime']` and read when a scrubber mounts (each
  turn mounts the other one). Time left is the default: an always-on end time is what people
  ask Jellyfin to hide. Player.svelte passes its `rate`. The label is worked out again on each
  position update; paused or stalled, one timer fires when the end time's minute turns. A
  trailer always shows the time left. The text swaps at once: polish/player.md PLY-17's 180 ms
  crossfade is left out (a departure), since the two texts differ in width and the track's end
  moves with the swap either way. Hit box: the row's 44 pt high, at least 44 wide, also in the
  compact upright scrubber (`styles/player-phone.css`); the web hides the label under its own
  clock. `test/phone/scrubber.endtime.test.js`, `e2e/scenarios/5n-phone-speed.test.mjs`.
- **When the title ends, on its page**: a movie's or single episode's gold button reads "Play ·
  ends 22:41" or "Resume · ends 21:58" (`screens/MovieDetail.svelte` `btnEnds`, the design's
  `.btn__sub`: callout at 72 % on the gold, about 5.1:1, with line-height 1 so the label keeps
  the button's one-em line and stays level with the play icon). It is the time of day the title ends
  if the button is pressed now, at Normal speed (the player opens at it), counted from the
  spot Resume starts at (`endClock` of `src/lib/speed.js`). The meta line and the resume line
  keep their text: at +24 % Text Size on a 375-pt iPhone either would wrap or run past its
  62 % cap, while the button holds "Resume · ends 17:45" in 199 of its 295 pt. A title without
  `RunTimeTicks` has the plain button. One timer, set to the moment the end's minute turns,
  runs only while the page is the shown one (Detail.svelte passes `active`; every route stays
  mounted), and a page shown again catches up at once. The web puts the same time in the meta
  or resume line instead (`docs/web/ARCHITECTURE.md`). `e2e/scenarios/5o-phone-ends-at.test.mjs`.
- **Rotate hint**: the portrait player's card "Turn your iPhone for full screen" (SPEC.md line
  198 lists it as a fixed part of the portrait layout: a departure) shows until the open
  player has been in landscape once on this iPhone (`localStorage['reel.playerTurned']`, set
  in Player.svelte, also by a player that opens sideways); after that it is never rendered
  and Up Next follows the overview. A turn while the player is closed does not count: the
  always-mounted player's media query fires on Home too. A session flag (polish/player.md
  PLY-05) would bring the card back nearly every evening, because iOS closes the app often.
- **No web font from Google at runtime**: Instrument Serif is self-hosted (`phone/public/fonts/`).
- **Design asset bug**: `docs/ios/vibereel-iphone/icons/home.svg` is corrupt (bell markup + a chunk
  of the gallery page); `phone/scripts/icons.mjs` overrides `home` with the tab bar's glyph.

## Layout

```
phone/
  index.html            viewport-fit=cover, theme-color, apple-touch-icon, manifest link
  vite.config.js        root = phone/, outDir phone/dist, target safari17 (iOS 17+)
  public/               manifest.webmanifest, icons, splash/ (launch screens), fonts/, sw.js
  src/
    main.js             imports styles, starts swupdate/badge/lifecycle/push/offline, mounts App
    App.svelte          shell: tab stacks, sheets, player modal, toast, offline banner
    styles/
      tokens.css        = design tokens.css (verbatim, font @font-face added)
      components.css    = design components.css minus section 18 (device frame)
      app.css           shell-level additions (foundation)
      home.css library.css detail.css player.css   one per workstream — add yours there
      player-phone.css  player rules the web build must not ship (imported by phone/src/main.js only)
      look.css          the look (see "The look"): imported last, by phone/src/main.js only
    lib/
      nav.svelte.js     REPLACES src/lib/nav.svelte.js for the phone build (see "Module redirects")
      focus-shim.js     REPLACES src/lib/focus.js (no-ops)
      lifecycle.js      REPLACES src/lib/lifecycle.js (phone lifecycle)
      router.svelte.js  tab stacks, push/pop, sheets, scroll memory
      gestures.js       longpress, edge-swipe back, double-tap actions
      freshness.svelte.js  automatic refresh: server change markers → onLibraryChange (no pull-to-refresh)
      icons.js          the design's icons as {name: {svg, fill}} (generated: phone/scripts/icons.mjs)
      conn.svelte.js    server reachability for the offline banner (conn, checkServer, noteError)
      homesnap.svelte.js  Home's last-session snapshot (seeds api.js's store via its __PHONE__-only
                        seedStore/storeEntries) — Home paints before its first frame, online or off
      blurhash.js       Jellyfin ImageBlurHashes → average colour / 32×18 canvas (hero, tile tints)
      keyart.svelte.js  the upright picture Home's slides and the title pages open on ("The look")
      artlight.js       the colour a picture lights its page in (`--tint`)
      safe.js           safeInsets(), reducedMotion(), EASE curves, bezier()/easeSheet
      devlogin.js       dev only: /?devlogin signs in from the dev server's /__devcreds
      swupdate.js       SW registration + update policy (apply only while hidden / idle at a tab root)
      restore.svelte.js route/scroll snapshot on hide, restored before the first mount (PWA-05)
      badge.svelte.js   app icon badge = the bell's unseen count (Badging API)
    components/         shared primitives (foundation owns): Icon, Art, Tile, Rail, Grid,
                        TabBar, TopBar, NavBar, Sheet, ContextMenu, Toast, StateMessage,
                        LoadError, Skeleton, Button, ProgressBar, ProgressRing, Badge,
                        TechBadges, TitleArt, Switch, Segmented, List/Row, OfflineBanner,
                        Avatar, Art (+ PagePlaceholder, scaffolding only)
    screens/            Login (foundation), Home (B), Library, Search, Chart (C),
                        MovieDetail, SeriesDetail, LookupDetail, PendingDetail, Person (D)
    sheets/             Accounts, Notifications, Settings (B); Filter (C)
    player/             Player.svelte + parts (engine/player workstream)
```

Shared node_modules at the repo root. Build: `npx vite build --config phone/vite.config.js`.
Dev: `npx vite --config phone/vite.config.js --port <yours>` (see ports below).

## Shell: launch, updates, icon badge

- **Launch screens** (`apple-touch-startup-image`): plain `#0a0a0c` PNGs in `public/splash/`, one per
  iPhone size and orientation, and the `<link>` block in `index.html` between `splash:begin/end` —
  both generated by `phone/make-icons.sh splash` from one table. iOS shows one only when its media
  query matches the device exactly (else white), and reads them at add-to-Home-Screen time: **add a
  table row for every new iPhone screen size**. `index.html` also inlines
  `html,body{background:#0a0a0c}` so the first frame is dark before any stylesheet. The splash
  images are hashed into the SW version but not precached. Nor are the pictures of Search's
  lists (`src/charts/<chart key>.webp`, `lib/chartart.js`; a list without one shows its
  leading posters): the worker keeps each one once Search has shown it. A list that isn't a genre
  shows its publisher's logo in the right half, so a Top 250's card says only "Top 250" (its
  ranker's name is there for VoiceOver).
- **`sw.js` stamping**: the `sw-precache` plugin stamps the sw.js of the build's *resolved*
  `outDir` (`--outDir /tmp/x` stamps `/tmp/x/sw.js`, never `phone/dist`).
- **Updates never reload under the user** (`lib/swupdate.js`): `reg.update()` on every return to the
  foreground; `controllerchange` only marks the update pending. It is applied on the next trip to
  the background (the app switcher's snapshot hides the reload), or after 60 s without input at a
  tab root with no sheet/modal/focused field/running offline download — never under the player or
  Login. No "new version" prompt. State restore (PWA-05) hooks in via `onBeforeUpdateReload()`.
- **Boot sequence** (PWA-02): `main.js` → `initLifecycle()` → `restoreRoute()` (rebuilds the stacks
  from the snapshot, below — before `initPushLinks()` strips a `?open=` deep link, which wins over
  it) → the rest → `mount(App)`. With a stored token the **shell mounts in the first frame**
  (App's `shell` = `R.booted || (token && userId && R.modal !== 'login')`: stacks, tab bar, edge
  swipe) while `GET /Users/{id}` runs; Home paints from its snapshot meanwhile. `R.booted` (set by
  `markBooted()` when the check passes, or fails for a network reason) still gates the
  activity/news polls, freshness and notification-tap routing, and `S.screen` stays `'boot'`
  until then (so `onAuthLost` ignores the screens' own 401s). A 401/403 → `forgetRoute()`,
  `resetStacks()`, `openLogin()`: the shell unmounts under Login and whoever signs in starts on Home.
- **State restore** (`lib/restore.svelte.js`, PWA-05): on every `visibilitychange → hidden`
  (lifecycle.js) and right before an update reload, `localStorage['reel.route']` =
  `{v, user, at, tab, stacks: {tab: {y0, routes: [{name, params, y}]}}}` — per tab the root's and
  the last 3 routes' `.screen` scrollTop; restorable routes: `detail`, `person`, `lookup`, `chart`,
  `settings`, `downloads` (never the player — the page under it is the stack top —, Login, sheets,
  or `pending`; params > 50 KB are skipped). `pagehide` marks it `closed` (the app was swiped away)
  unless `updateReloading()` or bfcache. At boot it is restored if same user, < 12 h, not
  `closed`, no deep link: all tabs' stacks via `router.restoreStacks()` (only the active tab
  counts as visited — the others mount on first tap), each page's scroll put back on its first
  showing once tall enough (≤ 2.5 s; transitions off meanwhile via `.route.vr-restoring`). One
  `/Items?Ids=` request checks every restored Jellyfin id; a gone item is cut from its stack
  (`cutRoute()`, a Back animation + toast when visible). New route names that should survive a
  restart need an entry in `RESTORABLE` (plain-JSON params only).
- **Icon badge** (`lib/badge.svelte.js`, Badging API; iOS shows it only for the Home Screen app with
  notification permission): unseen "Ready to watch" + unseen new seasons *only if* this device has
  season pushes on. The page stores the count in Cache Storage `vr-badge` → `/__badge`; `sw.js`
  adds one per push while the app sleeps; the page re-sets the true count on every foreground and
  on `vr-changed`. Opening the bell clears it.

## Module redirects (how the shared lib runs on the phone)

`phone/vite.config.js` has a `resolveId` plugin that redirects these files **whatever the import
specifier** (they are imported relatively from inside `src/lib`):

| TV module | Phone replacement |
|---|---|
| `src/lib/nav.svelte.js` | `phone/src/lib/nav.svelte.js` |
| `src/lib/focus.js` | `phone/src/lib/focus-shim.js` |
| `src/lib/lifecycle.js` | `phone/src/lib/lifecycle.js` |

Plus `define: { __PHONE__: true }` (the TV's `vite.config.js` defines `__PHONE__: false`). Use
`__PHONE__` in shared `src/lib` code for the few platform branches (device profile, stream URL,
picture service off, audio switching by restart). Keep TV behaviour byte-for-byte the same when
`__PHONE__` is false. Alias `$lib` → `src/lib`, `$p` → `phone/src` in the phone config.

### The phone `nav.svelte.js` shim

Must export **every name the TV module exports** (shared lib code imports them), with phone
semantics:

- `S` — a `$state` with at least the fields the shared lib reads: `screen` ('player' while the
  player modal is up, otherwise the top route's name), `base`, `epoch`, `detailId`,
  `detailType`, `pendingKey`, `lookup`, `lastPill`, `focusKey`, `ready`. Keep them in sync
  with the router.
- `openItem(id, type)` → push `detail` ({id, type}); `openPerson(id, name)` → push `person`;
  `openLookup(item)` → push `lookup` ({item}); `openPending(key)` → push `pending` ({key});
  `openHome()` / `returnHome()` → switch to the Home tab; `openLibrary(type)` → movies/shows tab;
  `openSearch()` → search tab; `openLogin(adding)` → login modal.
- **While the player modal is up** (`S.screen === 'player'`), an `open*()` whose target equals
  the route already under the modal (the player's exit navigation does this) must **only close
  the modal** — the page underneath is still mounted. Otherwise close the modal, then push.
  After every modal close the router bumps `R.playerClosed` (a counter); detail screens and
  Home watch it to refetch play state (the TV got that by remounting via `S.epoch`).
- `S.epoch` is bumped by every navigation, as on TV (the engine's "did we navigate away while
  awaiting" checks rely on it).
- Focus-memory helpers (`takeGridFocus`, `takeHomeFocus`, `takeDetailFocus`, `peekHomeFocus`)
  return null; `onBack()` pops.

### `router.svelte.js`

- `R` — a class instance with rune fields (reads/writes like a `$state` object):
  `tab: 'home'|'movies'|'shows'|'search'`, `stacks: {tab: Route[]}` (`$state.raw`: replaced,
  never mutated), `sheet: null | {name, params, key}`, `modal: null | 'player' | 'login'`,
  `playerClosed` (counter), plus shell fields: `toTop` (counter, active tab tapped at root — App
  scrolls the top route's `.screen`s itself), `anim` (running push/pop: `{dir, from, to, gone?,
  back?, dur?, replace?}` — `back` marks a pop, `dur` is set by App's `leave()`, `replace` a
  `replace()`), `peek` (route an edge swipe reveals), `booted` (session known good — polls and
  push routing wait for it; the stacks mount before, see "Boot sequence"), `visited` (a tab's pages
  mount on its first visit only — no Movies/Shows/Search fetches at boot).
- `S` (the TV-compatible nav state) is defined in `router.svelte.js` and re-exported by the nav
  shim; `S.screen` has a setter, so the engine's `S.screen = 'player'` / `S.screen = S.base`
  open / close the player modal. `S.base` uses TV vocabulary (`library` for the movies/shows
  roots).
- `Route = { name, params, key }` (key unique per push).
- API: `push(name, params, {animate})`, `pop({animate})`, `popToRoot()`, `switchTab(tab)`
  (active tab again → pop to root; again at root → scroll to top), `openSheet(name, params)`,
  `closeSheet()`, `openPlayer()`, `closePlayer()` (modal only — to END playback call the engine's
  `exitPlayer()`), `replace(name, params)` (swap the top route: pushed over the old page, which
  then leaves the stack — PendingDetail's Open), `top(tab?)`, `beneath(tab?)`, `stack(tab?)`,
  `resetTab(tab)`, `markBooted()`, restore helpers `restoreStacks()`, `cutRoute(tab, key)`,
  `resetStacks()`,
  `openLoginModal(adding)`, `closeLoginModal()`; shell helpers `scrollToTop(scroller)` (smooth,
  stops a fling first — tab re-tap and the bar taps use it), `takeFocus(key)` / `pruneFocus(live)`
  (VoiceOver focus handed back on pop — push() remembers it).
- Every route of every stack stays **mounted**; only the top of the active tab is visible
  (others `hidden`) — scroll position and loaded data survive back navigation for free. During
  an edge-swipe pop the route beneath is revealed and translated. Cap: 10 routes per stack
  (deepest-but-root dropped first).
- **The tab bar belongs to the four roots** (NAV-17, UIKit's `hidesBottomBarWhenPushed`): every
  pushed route is `.route--deep` (`z-index: --z-route-deep`, above `--z-tabbar`, below the
  banner), so a push slides/zooms over the bar and a pop or edge swipe reveals it with the root.
  App draws the bar only while a root is on screen (at rest, in a push from / pop to it, under
  `R.peek`) and makes it inert off-root; deep routes pad to the home indicator (`--page-bottom`),
  and the toast and offline banner drop to the bottom edge there. App's inline route z-indexes
  (leaving page, `replace()` lift) are relative to `--z-route-deep`. The bar takes taps only;
  its lens glides to the tapped tab (TabBar.svelte).
- **Transitions are interruptible** (polish NAV-01): App's push/pop start from where the pages
  are (`cur()`), a pop's leaving page is animated by App itself (Svelte's `out:` only keeps it
  alive), durations scale with the distance left (`DUR.push` = `--dur-push`, one token). An edge
  swipe may start mid-push and takes the pages over. Reduce Motion: forward = the new page
  dissolves in, back = only the leaving page dissolves out. A push hands focus to the new page's
  title, a pop back to the tapped element (NAV-09). A programmatic focus target (`tabindex="-1"`)
  never draws a ring (`app.css`); keyboard `:focus-visible` rings stay on real controls.
- A screen is a Svelte component receiving `{ params, active }` props (`active` = it is the
  visible top of the active tab **and** no modal (player/login) covers it). A screen renders its
  header (TopBar/NavBar) as a sibling of its `.screen` scroller; the route wrapper is
  `position:absolute; inset:0`. Screens register in `phone/src/screens/index.js`: `{ name: Component }`. Names:
  `home, movies, shows, search, chart, detail, person, lookup, pending, settings, downloads`.
  `detail` dispatches on `params.type` to MovieDetail / SeriesDetail (like the TV `Detail.svelte`).
- Sheets register the same way in `phone/src/sheets/index.js`: `accounts, notifications,
  filter, offline` (player pickers — the tracks, chapters and episodes panels — are the player's own, not router sheets).
  A sheet receives `{ params }` and renders `components/Sheet.svelte`; App's host adds scrim and
  the present/dismiss animation. Behind a `large` sheet the page recedes into a card (SHT-03):
  `.presenter` wraps the stage, the tab bar and the offline banner and is scaled on the sheet's
  progress; at rest it carries no styles. Overlays that must not scale (scrim, sheet host, player,
  Login, Toast, ContextMenu, ActionSheet) stay outside it. The player's pickers are `<Sheet>`s
  mounted by the player itself (see PHONE-API).
- The player modal: App mounts `$p/player/Player.svelte` once, inside `.playerhost`, and passes
  `open` (= `R.modal === 'player'`). The host is a transparent, click-through box (never
  `hidden`): Player shows and hides its own element, fades it in on open, animates its own closes
  (X, busy-X, Esc, swipe-down) before calling `exitPlayer()`, and keeps itself displayed for a
  ~180 ms fade after an engine-initiated close (polish PLY-01/02). A close from our controls must
  go through Player's `dismiss()`, not `exitPlayer()` directly, or it cuts.
- Every placeholder screen/sheet file says which workstream overwrites it.

## The look

Redrawn on 2026-12-26. It is `phone/src/styles/look.css`, imported last and only by the phone; the
other stylesheets are shared with the web build, which has a look of its own. A rule that is about
how the iPhone app looks goes there, never into `components.css` & co. Three ideas carry it:

- **Pictures are upright.** Jellyfin keeps one backdrop per title, 16:9; full width on an upright
  phone that is its middle third, blown up. TMDB also has posters without lettering, and Jellyfin
  lists them to every signed-in user (`/Items/{id}/RemoteImages?type=Primary&providerName=TheMovieDb`,
  1–6 KB; the pictures come from image.tmdb.org, as the posters of titles to add already do). One of
  them, 2:3 across the whole width, is what Home's slides and a title's page open on, under the
  title's own logo (`lib/keyart.svelte.js`: `keyArt(id)`, `askKeyArt(id)`; on Home an episode wears
  its show's, its own page keeps its still). Which one: the first eight that are upright, ≥ 780 px
  wide and have no language are weighed on a 24×36 thumb — what TMDB's voters liked, less glare
  behind the clock, the title and Play. The choice and its colour are kept on the iPhone (`reel.keyart`, 400
  titles), so a second visit asks nothing and has both before its first frame; a title without
  one is asked again after 14 days. A page waits 2.5 s, then shows the backdrop and keeps it: an
  answer that comes later is for the next visit, so no picture changes while somebody looks at it.
  Held sideways, without such a poster, offline without the picture, or when it doesn't load: the
  backdrop, as before.
- **A picture lights the page it is on.** Its colour runs from its foot down behind what follows
  (`--tint` on the `.route`, set by `use:lit`; `lib/artlight.js`). `shade()` caps the light's
  luminance at 0.045 in linear light, so on every hue a lit page's `--text-dim` keeps 6.2:1 and
  its `--text-faint` 4.6:1. Home's lights cross over with the slides, on the same number.
- **Gold is for the way ahead**: the one button to press, how far you are, where you are. A picked
  chip, season or kind is white; every other control is white on glass.

What follows from them:

- A title page has one of three heads (`components/detail/DetailHero.svelte`): `.detail__hero--tall`
  (key art), `.detail__hero` (the wide picture) and `.detail__poster`, for a title that isn't in the
  library: its poster as a card in its own light. Title, facts and buttons stand on one axis under
  it; what is read keeps the left edge.
- **A download fills its poster from the bottom** (`.tile__fill`, `.detail__fill`: a veil over the
  part still missing, `--p`), with the percent as a chip; it replaced the ring. The page's status is a
  line of text.
- Trending is a ranking, so its first ten carry their number (`.home__num`).
- Signing in stands on the TV app's film strip (`public/bg-reel.webp`, not precached: signing in
  needs the server anyway).
- A chart's page opens on the picture of its card (`.chart__art`), its filter is one chip with a menu
  ("All titles / Not in library / In library"); the web keeps its Segmented.
- Bars have no edge and no blur: what scrolls up fades out under them in the page's own colour (a
  show's pinned seasons go on with it: `.detail__pills::before`). The bell and the avatar share one
  pane of glass. Sheets that hold only what they need float 8 pt off the screen's edges (the gap at
  the bottom is a clear border, so a sheet's travel is still its height).
- ⚠️ **iOS blurs the strip under the status bar of a Home Screen app**, ~28 pt into the page (seen
  on 27.2 in the simulator; 26 unchecked). The bell's count and the avatar's top stood in it. In
  standalone, upright, `--safe-top` is therefore the inset + 16 pt.
- ⚠️ **TMDB sends its CORS header only to a request with an `Origin`, and no `Vary`**: a size an
  `<img>` has already cached can't be read on a canvas. The sizes read for a colour (w92, w185) must
  never be the `src` of an `<img>`.

Tests: `test/phone/keyart.test.js`, `e2e/scenarios/5s-phone-key-art.test.mjs`. To look at it:
`tools/render/README.md` (local) shoots every screen on the demo library and runs the build in the
iOS simulator, which is where type, the status bar's blur and the safe areas can be judged; headless
Chrome has neither SF nor the blur.

## UI rules

- Use the design classes exactly (`.tile`, `.tile--poster`, `.rail`, `.btn--primary`, …). Don't
  invent parallel classes for something components.css already has. New classes go in your
  workstream's CSS file, global BEM-ish names, tokens only.
- Images: `.art > img`, set `src` via `imgUrl()` from `src/lib/api.js`; use
  `use:decoded` (`src/lib/decoded.js`) for backdrops. Posters `loading="lazy"`.
- Every async load follows the TV app's pattern: a `dead` flag in `onDestroy`, request
  generations, `LoadError`-style retry that returns its promise, never raw `e.message`
  (use `errText(e)`).
- No hover styles. Press states are `.pressing` from `lib/press.js` (delayed, scroll-safe; add a
  new pressable's class to its `SEL`), styled in components.css — never `:active`.
- Text isn't selectable app-wide (app.css); add `class="selectable"` where copying helps.
- Motion: transform/opacity only; honour `prefers-reduced-motion`.
- Skeletons (`.skel`) stay still 400 ms, breathe 3 times, then rest at 0.7 — nothing loops. Put
  `.fade-in` on the first real content that replaces a skeleton.
- No scroll indicators anywhere (a global rule in `app.css`, the user's call on 2026-10-01 —
  it reverses PWA-10). Don't re-enable them per element.
- Touch: long-press via `use:longpress` (500 ms, cancels on move > 10 px, suppresses the click).
  A context menu lifts its preview out of the pressed element by itself (`pressSource`, no wiring).
  **Destructive confirmations use `confirm()` (lib/confirm.svelte.js → the action sheet)**, never a
  second context menu with a disabled caption row: a menu chooses, an action sheet confirms.
- Home shows the title to resume once: the hero's first slide is the latest title in progress
  (one `cw` slide, then up to four new arrivals, none of them a title in progress), and
  Home.svelte's `rail` is Continue Watching without it (no rail when it was the only one). With
  nothing in progress the first slide is the first Next Up episode instead (kind `next`: "Next
  episode", Play, no bar); `paint` takes it out of Next Up and its show is no new arrival's
  slide. Resume, Details (a round glass ⓘ, `.hero__info`: a tap on the picture opens the page
  too) and, for that title, the glass ⋯ stand in one row. The ⋯ (`.hero__more`, "More actions
  for <title>", a `!__WEB__` block of the markup; `heroMore` lifts the preview out of the hero's
  text) opens the title's tile menu without "Go to show / movie", and so does a hold on the text
  (`heroPress` = `longpress`; `.holding` dims the text, home.css); a new arrival's slide has
  neither. The hero goes back to its first slide when the Home tab is shown again,
  the app returns to the foreground or the player closes, and a hero resting there stays on
  the first slide whatever a refetch puts in it; a page pushed from Home keeps the slide.
  A requested title Jellyfin does not have yet leads the Recently Added rail of its kind (the
  `latest` snippet's `pendMovies` / `pendShows`, since 2026-11-28 on the phone too): the
  activity groups no tile of the rail claims (`unclaimedGroups`), each looked up once with
  `findJellyfin` (the rail is only the 16 newest; a failed lookup is repeated with the next
  feed) and drawn when the library has no such title. Computed while Home is shown; a hidden
  Home keeps its tiles. The tile's poster fills up with the download (or says Queued) and is
  captioned with its status without the percent ("Downloading": the chip on the poster holds
  it). The web captions this tile
  as its grid tile instead (`downloadOf`'s sub, a problem with its reason; see
  docs/web/ARCHITECTURE.md). A movie that is downloading is captioned with the time left
  instead, in the compact form of Home's other captions ("1h 11m left", from `etaText` of
  Library.svelte), and its name is
  "<title>, Downloading 43%, 1 h 11 min left"; with no time in the feed, for a show and
  while `act.stale` the status stays. The same caption is on
  a Trending tile of that movie and in the menu's preview. The tile opens the pending page
  and has the grid tile's long-press menu (`lib/pendmenu.js`: Open · Cancel download…).
  `components/Rail.svelte` keeps a track resting at its start there when tiles are added
  (scroll snapping would follow the old first tile and cut the new one off).
  `e2e/scenarios/5f-phone-home-pending.test.mjs`, `test/phone/home-pending.test.js`,
  `test/phone/pendmenu.test.js`.
- The watched action under Play on a title page (ActionBar, `id: 'watched'`) names what a tap
  does while it is off: "Mark as watched" (neutral), then "Watched" (gold,
  `aria-pressed=true`); the words of the long-press menus and of the web's pill. The design
  source (SPEC.md ActionBar, screens/04 and 05) captions it "Watched" in both states, which
  read as a status on an unwatched title. The caption is one line beside up to three other
  actions (the actions stand 92 pt apart, 88 on 375, and each box is 102 wide: the words measure
  98 in SF) and wraps to two, centred under its circle ("Mark as / watched"), when the text is
  large (`.action` `text-align: center`, which changes nothing on the web's one-line pills).
  `e2e/scenarios/5g-phone-watched.test.mjs`.
- A Movies / Shows grid tile's caption says what the grid is sorted by (`lib/sortsub.js`
  `sortSub(sortId, item)`, passed as the Tile's `sub` by `screens/Library.svelte`, also for
  the long-press preview): Runtime → "1 h 32 min" (`runtimeOf`, the title page's format,
  without the year: both would not fit a three-column tile), Rating → "1990 · ★ 8.7" (the
  chart tile's format). Every other sort, and a title without the value, keeps the year;
  pending tiles and tiles with a download in flight keep their download caption. No field is
  added to `LIST_FIELDS`: Jellyfin always returns `RunTimeTicks` and `CommunityRating`.
  `test/phone/sortsub.test.js`, `e2e/scenarios/5h-phone-sort-caption.test.mjs` (also that
  every caption fits its line at +24 % text on a 375 pt screen). A partly watched show
  (the condition of Tile's progress bar, `UserData.PlayedPercentage` and not `Played`, plus
  `UnplayedItemCount > 0`) reads "6 to watch" instead of the year, except sorted by First
  aired (`year`); the web's "6 episodes left" does not fit a three-column tile at +24 % text
  (folded with `__WEB__` in the helper). It departs from screens/03-library-shows.html,
  which captions such a tile with the next episode ("S2 · E4"): no grid request carries it.
- The Movies / Shows chip row (`.lib .chips`, `styles/library.css`) scrolls sideways when
  its three chips are wider than the screen (Movies at 393 pt: 422 of 393), and fades over
  the gutter at both edges with a static `mask-image`, so a chip that runs off the screen
  reads as a row that scrolls and not as a cut pill (docs/ios/polish/library-search.md
  LIB-05, built without its scroll listener: nothing runs on an idle screen). The row's side
  padding is the gutter, so the first chip at rest and the last one at the row's end are
  clear of the fade. The web resets it (`web/src/styles/browse.css`): the row fits there.
  `e2e/scenarios/52-phone-library.test.mjs`.
- A show page's resume line (over Resume, while `nextResume`) reads "Hollow Signal · 22 min
  left": the episode's name (its S · E only when the name is empty), then the time left. The
  season and episode are on the Resume button right below, so the line does not repeat them;
  the name ellipsizes (`.detail__resume-ep`, `styles/detail.css`) and the time left never
  does. The web renders the same line. `e2e/scenarios/5e-phone-season.test.mjs`.
- A show page's action row has "Restart E3" on the phone while the episode Resume would
  continue is in progress (`nextResume`; the phone branch of `screens/SeriesDetail.svelte`
  `actions`, between the watched action and Download): a tap plays that episode from 0
  (`startOver(next)`). The caption names the episode, because a bare "From start" read like
  starting the show over, and leaves the season to the Resume button above it, so four
  captions fit one line at 375 pt (at +24 % text it wraps to "Restart / E3"). The web's own
  branch says "Restart S1 · E3". `e2e/scenarios/5d-phone-restart.test.mjs`.
- A show page's action row has Download on the phone (`lib/seasonsave.js` `seasonAction(eps)`,
  added by `screens/SeriesDetail.svelte` in the phone branch of `...(__WEB__ ? […] : […])`, so
  the web bundle has neither the action nor the module). A tap saves what is left to watch of the shown
  season: its unwatched episodes (all of them when the whole season is watched) that are not
  saved or on their way on this iPhone; a failed copy counts as not saved. It opens the
  Download sheet with `{ items }`: the sheet names the set ("Show · Season 1 · 6 episodes
  (E3–E8)", the range only without a gap), fetches each episode for its file's bitrate, shows
  the set's total per quality and "Download 6 episodes · 8.4 GB". `queueDownload(list,
  quality)` appends them in episode order under one `added` stamp with one toast, so they
  download in that order; Downloads lists them by season and episode under their show. While
  a copy of the season is unfinished the action reads Downloading (the running copy's ring) /
  Waiting / Paused, with nothing left to save Downloaded (gold); each leads to Downloads. A
  single episode is still saved from its row's long press.
  `test/phone/seasonsave.test.js`, `e2e/scenarios/5i-phone-season-download.test.mjs`.
- The screen stays on while a copy is being fetched (`lib/awake.js`, imported only by
  `lib/offline.svelte.js`, so it is not in the web bundle). `pump()` calls `keepAwake()` when it
  starts a copy and `letSleep()` when nothing is left running (done, paused, deleted, failed,
  out of room, parked after the retries); `fetchOnce` calls `keepAwake()` after every stored
  segment. In between one screen wake lock is held (`navigator.wakeLock.request('screen')`; it
  works in the installed app from iOS 18.4, before that nothing changes and nothing on screen
  claims it). iOS drops the lock when the page is hidden: it is asked for again on
  `visibilitychange`. The first request after a launch needs a tap: the Download button's and a
  Downloads row's reach `pump()` synchronously; a queue the app resumed by itself is refused,
  and one capture-phase `click` listener asks once more. A tap that is refused too is not
  followed by another request (not from a stored segment, not from a later tap) until the app
  returns to the foreground or the lock is let go and wanted again (the queue ended and a new
  one starts, or a stalled copy moves again). Five minutes without a stored segment
  release the lock (a stalled fetch must not keep the screen lit); the next segment takes it
  again. No timer or listener is left once the queue ends.
  `test/phone/offline.awake.test.js`, `e2e/scenarios/5m-phone-download-awake.test.mjs`.
- Downloads lists the copies in sections (`lib/dlgroups.js` `groupDownloads(list)`): one per
  show, headed by its name, the episodes in watch order (season, then episode) with "S1E3" as
  their second line, and one "Movies", newest first. Sections are ordered by their newest
  copy; the footer stands once, under the last. Season and episode are parsed from the
  entry's `line`; an entry without `seriesId` joins the section of the show's name, one
  without any show name the section "Episodes". While a copy is unfinished the page head
  adds "9 of 12 downloaded" under the space line: an unfinished row sits at its episode's
  place and can be below the first screen. Copies that wait for a tap are named after the
  count ("9 of 12 downloaded · 2 paused · 1 failed"), so a line that stays because nothing
  is moving says so; queued and running copies are not named.
  `test/phone/dlgroups.test.js`, `e2e/scenarios/5j-phone-downloads-groups.test.mjs`.
- Downloads marks watched copies and removes them in one step. A finished copy's status line
  ends in "· Watched" when its entry is `played` and it was not begun again (`pos` over 60 s
  reads "watched to N min" instead). `played` comes from the copy's own playback (`record()`)
  and from Jellyfin: `refreshWatched()` (`lib/offline.svelte.js`), called when the page comes
  up or the server returns, asks `/Items?Ids=` once for the account's finished copies and
  takes `UserData.Played` for every entry without a pending `sync`, and with it the server's
  position when its `LastPlayedDate` is later than the copy's (`takeNewer()`: a watched title
  begun again on the TV reads "watched to N min"); an id the answer lacks and
  a failed request change nothing. While at least one copy
  reads "Watched", a row "Delete watched" with their number and size ("6 · 2.2 GB") stands
  between the head and the sections; one action sheet names both, then `deleteDownload(id)`
  runs for exactly those copies. No selection mode and nothing automatic.
  `test/phone/offline.play.test.js`, `e2e/scenarios/5j-phone-downloads-groups.test.mjs`.
- Saved episodes roll on. `playOffline(id)` looks up the copy that directly follows
  (`lib/dlgroups.js` `nextSaved(list, entry)`: same show and account, state `done`, E+1 of the
  season, or E1 of the next season when no later episode of this one is saved; never across a
  gap) and names it to the player with `feedNext({ item, play })` (`src/lib/player.svelte.js`,
  inside `__PHONE__ && !__WEB__`). `item` is the next copy's manifest item with `Id: null` (no
  request for it) and `_art` (its saved still); it becomes `P.next`, so the Up Next card (last
  20 s: a copy has no credits marker), the portrait row and the lock screen's Next are the
  streamed ones, under the same Autoplay switch and "Still watching?" hold. `playNext()` on
  such a feed is `rollFeed()`: the copy's `exit(pos, dur, started)` records where it ended
  (from 90 % on as watched), the loading card shows the next item and `play()` =
  `playOffline(nextId, { within: true })` starts it in the open player; when that resolves
  false (copy deleted or damaged) the player closes over the list. After the last saved
  episode the player closes as before. A copy never rolls on to a stream.
  `test/phone/player.feed.edges.test.js`, `test/phone/offline.play.test.js`.
- Without the server, Home starts saved copies. While `conn.offline`, the hero's Resume / Play
  and a Continue Watching / Next Up tile whose item has a finished copy of this account
  (`entryOf(id)?.state === 'done'`) call `playOffline(id, { last: item })` (`Home.svelte`
  `playSaved`, inside `!__WEB__`); the hero's button is enabled for such a title and disabled
  for every other, a tile without a copy is disabled like that button (`offTile` → Tile
  `disabled`: `aria-disabled`, 0.4 opacity, no tap, no press; its long press still opens the
  menu), so the saved tiles stand out, and "Play from beginning" stays
  disabled. `last` is the item Home painted (the snapshot keeps `PlaybackPositionTicks` and
  `LastPlayedDate`): `playOffline` takes its position by the rule it applies to a fresh server
  answer (later than the copy's `posAt`, and nothing of the copy's left to sync), so Resume
  starts where the hero's progress bar says. With the server answering, the same taps stream.
  `test/phone/home.freshness.test.js`, `test/phone/offline.play.test.js`,
  `e2e/scenarios/5l-phone-home-saved.test.mjs`.
- Search's results return to their top when a keystroke changes the query (`Search.svelte`
  `onInput`, which sets `focusY` with it so the jump is not read as a scroll that puts the
  keyboard away), never when an answer lands: the titles to add arriving, or Enter on the query
  already shown, leave the scroll position alone. `e2e/scenarios/54-phone-search.test.mjs`.
- Search looks shows and movies up in parallel (`Search.svelte` `run()`). A kind whose lookup
  fails is named in a note between the count and the grid ("Shows to add didn’t load. …", with
  Try again), so a short list never passes for the whole answer; with nothing found the page is
  "Search didn’t work", never "No results". A kind reel-api has not configured
  (`not_available`) stays silent. The note's `.srch__note` is a polite live region from the
  first "Searching…" on. `e2e/scenarios/54-phone-search.test.mjs`.
- Safe areas via the tokens' `--safe-*` helpers. The app runs `display: standalone` with the
  **`black-translucent` status bar** (again since 2026-10-01; opaque `black` 2026-09-30 → 10-01):
  pages draw behind the status bar and the Dynamic Island, `--safe-top` ≈ 59 pt in portrait,
  every top edge pads with it. iOS 26 sizes such a web view one status-bar height short of the
  screen (WebKit 301108), so in standalone body/#app are `height: 100lvh` (the one unit reported
  to span the screen); elsewhere `position: fixed; inset: 0`, no other vh units, no JS-measured
  heights. ⚠️ Unverified on the iPhone: if a black band remains under the tab bar it is outside
  the web view, and the fix is the opaque status bar again (+ remove and re-add the app).
- Wordmark: the full "VibeReel" only on Login; the TopBar carries the short mark
  (`.wordmark--short`: upright V, italic gold R). `index.html` preloads both the regular and the
  italic InstrumentSerif (the R is on Home's first frame).
- Glass (`backdrop-filter`) is for chrome that appears a few times per page: bars, sheets, panels,
  the toast, a detail heading. **Chips on tile art** (badges, the quick-add +, the download ring)
  use `--chip-bg`, a flat 88 % tint — a grid of a few hundred blurs (Top 250's rank badges) costs
  a blur pass per chip per scroll frame for a nearly invisible effect. `.badge--gold` never blurs.
  The toast stays mounted but goes `visibility: hidden` + no blur after its fade.

## Performance (audit + fixes, 2026-10-01)

Measured in headless Chrome as an iPhone (393×852 @3, 4× CPU throttle — Blink, not WebKit) plus
code reading; the app needed targeted fixes, not a rewrite. Boot ~120 ms FCP unthrottled, Home
scroll ~1 % dropped frames, no leaks over repeated tab/detail cycles. Rules that came out of it:

- **Polling** — `/api/activity` goes out every 4 s only while something moves (a `downloading`
  grab with speed > 0 — stalled torrents report `downloading` at 0 for days —, any feed change in
  the last 2 min, or 2 min after `boostActivity()` from Add/Get/cancel and their undos), else
  every 30 s (was 15/min on an idle Home: the radio never slept). The stale mark needs two failed
  slow polls. `mlMetadata`'s cache is LRU 30 on the phone; landed checks wait while hidden; the
  badge's Cache Storage write happens only on a change.
- **Fields** — phone tiles don't read `MediaSources` (~11 KB/movie): Library's `listPath` asks
  `UserData,ProductionYear,PremiereDate,ProviderIds` + `EnableImageTypes=Primary&ImageTypeLimit=1`
  (126 movies 1.3 MB → 0.11 MB), `/Similar` sends no Fields (19.8 → 4.1 KB), Person only
  `People`, digested to `role` on arrival. Don't use `GRID_FIELDS` for phone tiles. Home's two
  Recently Added requests (`LATEST_FIELDS`) carry no `Overview`: nothing on Home prints one
  (−10 % of both answers against the e2e fake's one-line overviews; the play-state rails keep
  `ITEM_FIELDS`, a tap plays from that item).
- **`R.playerClosed`** isn't bumped for a trailer close (`R.playerQuiet`, kept by
  `lib/playclose.svelte.js`). Listeners mark themselves stale and refresh when showing (Detail's
  pattern); Library adds a 5-min re-read on return for what freshness can't see (an older title
  un-watched elsewhere, Home's own mark-watched, new artwork). Chart's `libIndex()` is tied to the
  close count (My library passes `fresh` and re-reads it on every showing), returns the same
  object when nothing visible changed, and folds names lazily once.
- **Mounting** — Library mounts 12 tiles, then time-budgeted slices (8 ms target, 6–42 tiles);
  the activity merge rebuilds its id/name lookups only when `items` changes and a hidden grid
  catches up when shown. `restore.svelte.js` reads `scrollTop` 150 ms after scrolling rests (or on
  a save), never inside the scroll event — that forced a second layout in frames that mounted tiles.
- **Home hero** — blur copies come from a small rendition (`heroBlur`: 480 px of the backdrop, w185
  of key art), one canvas per idle task, not in the first 3 s, never during a touch or glide (Chrome re-decoded the 1920
  `<img>` for canvas despite `decode()`: ~120 ms/slide at 4×; `createImageBitmap` was worse in
  WebKit). The hero never advances by itself (it holds Resume; only a swipe moves it), so an
  idle Home sits at ~0.1 % CPU. Only cur ±1 slides hold a backdrop. Rails
  are `$state.raw` + per-item signatures; failed rails retry alone; no full reload after 10 min
  away (freshness covers it).
- **Detail** — NextUp is prefetched with the seasons (`nextUpPath()`). A show's page opens on
  the season of the NextUp episode (by `SeasonId`, else by season number), so Resume/Play, the
  active pill and the "Up next" row agree; without a NextUp episode it opens on the first
  season not fully watched (`startSeason()`). The rows wait for NextUp at most 1 s from mount
  and never change season afterwards; a refresh keeps the selected pill. ActionBar's each walks
  keys, not action objects (`animate:flip` measures every item on any array change — feed fast
  values like a download's `p` through a getter); SeasonPills detects pinning with an IO on
  `.pills__mark`, glass on a permanent `::before` faded by `.pills--sticky`.
- **Streams** — segfeed's window is a 96 MB byte budget (10–45 s ahead, 5 s behind; offline 20 s);
  on quota it evicts, then shrinks the window; it sleeps until the buffer drains to ⅔ and wakes on
  `seeking`/`waiting`/`startstreaming`; a growing playlist is polled every 1 s only near its end,
  else 10 s. Phone trailers ask `/api/trailers/<id>@1080` (falls back to the plain id against an
  older backend). Offline segments `put()` straight from the response; the orphan sweep runs ~10 s
  after boot and only when stamped dirty (`reel.offline.swept`) or weekly. Chapter thumbnails are
  cut once per film from the trickplay sheets (this server extracts no chapter images); the PGS
  canvas is hidden while no subtitle is drawn; the scrubber moves with transforms.
- **Not done, needs the iPhone (Safari Web Inspector → Timelines/Layers):** DetailHero's
  scroll-driven parallax at 120 Hz; `content-visibility: auto` on grid tiles (Safari 18+ only; in
  Blink it *doubled* dropped frames at 600 tiles); the zoom transition's `clip-path` keyframes.
  Touch-move latency: Svelte delegates `pointermove`/`pointerdown` to the root, which WebKit
  treats as blocking listeners, so making `edgeSwipeBack`'s `touchmove` lazy or passive gains
  nothing (and attaching it at `touchstart` is too late for that swipe on iOS).

## Workstreams and file ownership

Only edit files you own. If you need a change in someone else's file, write it in your final
report (the integrator applies it) — except trivial additions to `phone/src/screens/index.js`
/ `phone/src/sheets/index.js` (one line per screen, append only).

| Workstream | Owns |
|---|---|
| **F — Foundation** | `phone/` scaffold, `vite.config.js`, `index.html`, `public/` (manifest, icons, fonts, sw.js), `main.js`, `App.svelte`, `styles/tokens.css`, `styles/components.css`, `styles/app.css`, `lib/*` (router, nav shim, focus shim, lifecycle, gestures, icons), `components/*`, `screens/Login.svelte`, `screens/index.js`, `sheets/index.js`; `src/lib/config.js` (phone defaults under `__PHONE__`) |
| **E — Engine & player** | `src/lib/player.svelte.js`, `tracks.js`, `trailerstream.js`, `trailer.js`, `segments.js`, `pendingplay.js`, root `vite.config.js` (`define` only), `phone/src/player/*`, `phone/src/styles/player.css` |
| **I — Infra** | the NAS's NixOS config (not in this repo), `phone/deploy.sh`, `docs/ios/MEDIA-TEST.md` |
| **B — Home & account** | `phone/src/screens/Home.svelte`, `phone/src/sheets/{Accounts,Notifications}.svelte`, `phone/src/screens/Settings.svelte`, `phone/src/styles/home.css` |
| **C — Library & search** | `phone/src/screens/{Library,Search,Chart}.svelte`, `phone/src/sheets/Filter.svelte`, `phone/src/styles/library.css` |
| **D — Title pages** | `phone/src/screens/{Detail,MovieDetail,SeriesDetail,LookupDetail,PendingDetail,Person}.svelte`, `phone/src/components/detail/*`, `phone/src/styles/detail.css` |

Other shared `src/lib` modules (`api.js`, `medialib.js`, `activity`, `landed`, `news`, `lookup`,
`libview`, `homehide`, `played`, `trackprefs`, `searchrank`, `format`, `account`, `settings`,
`toast`, `me`, `cancel`) are **read-only** for B/C/D — if one needs a change, report it.
`phone/src/screens/MyLibrary.svelte`, `phone/src/lib/mylib.js` and `phone/src/styles/mylibrary.css`
belong to **B** (account area).

To start playback, screens call the engine's existing functions (`play(id, resumeSec)`,
`playEpisode`, `playFromHome`, `playPendingStream`, `playTrailerStream` / `trailer.js`) — the
player modal opens itself when the engine sets `S.screen = 'player'` (the nav shim reflects that
into `R.modal`).

## Dev ports (one dev server each, never kill another agent's server)

F 8900 · E 8901 · B 8902 · C 8903 · D 8904 · integration 8905.

## Verifying your work

- `npx vite build --config phone/vite.config.js` must pass; and **`npx vite build`** (the TV
  build) must still pass if you touched `src/lib`.
- Look at your screens in headless Chrome at iPhone size, e.g.
  `google-chrome-stable --headless=new --user-data-dir=$(mktemp -d) --hide-scrollbars
  --window-size=393,852 --force-device-scale-factor=2 --screenshot=out.png http://127.0.0.1:<port>/`
  or drive it over CDP with `--remote-debugging-port=<yourport+1000>` (touch emulation:
  `Emulation.setTouchEmulationEnabled`, `Emulation.setDeviceMetricsOverride` 393×852 mobile).
  The Claude-in-Chrome tools drive the user's one real Chrome: only one agent at a time may use them
  (in a new tab), against `phone/dev-chrome.sh` → http://127.0.0.1:8930/__frame (see `phone/DEV-CHROME.md`).
  Parallel agents use headless Chrome instead.
  Compare against the design screen HTML side by side. Keep screenshots in your scratchpad, not
  the repo.
- The dev server talks to the real Jellyfin; log in with the stored TV account if needed — ask
  the integrator (report it) rather than guessing credentials. Don't modify watched state or
  add titles to the library while testing unless you revert it.
