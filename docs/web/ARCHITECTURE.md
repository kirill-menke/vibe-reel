# VibeReel Web: architecture

The desktop web client (`web/`) is the iPhone PWA's screens and the shared `src/lib`
engine under a desktop shell, for Chrome and Firefox with a mouse and a keyboard. It is
served from one HTTPS origin together with Jellyfin (`/jf`) and reel-api (`/ml`), like the
phone app, and streams Jellyfin's HLS fMP4 remux through Media Source Extensions.

## Build: one more flavour of the phone build

```sh
npx vite build --config web/vite.config.js     # → web/dist (hashed assets)
npx vite --config web/vite.config.js           # dev server, http://127.0.0.1:8910
```

- **Defines.** `__PHONE__: true, __WEB__: true`. The TV build defines both `false`, the
  phone build `__WEB__: false`. Web-only code sits behind `__PHONE__ && __WEB__`, or
  `__WEB__` inside a `__PHONE__` branch, so both other bundles constant-fold it away. They
  stay **byte-identical** to a tree without the web client. A scratch build of the TV
  `app.js`/`style.css` and of the whole `phone/dist`, md5-compared before and after, is the
  check.
- **Svelte markup.** Svelte never folds a constant into its static template, so
  `<p>{__WEB__ ? 'In this browser' : 'On this iPhone'}</p>` would move the phone bundle.
  `vite.svelte-consts.js` (in both the phone and web configs) folds
  `{__WEB__ ? '…' : '…'}` in markup to plain text, and `__WEB__ ? '…' : '…'` in expressions
  to the chosen literal, before the compiler runs.
- **Identity.** Jellyfin lists the client as `VibeReel Web` on device `Web`. DeviceIds start
  `reelweb-` (`src/lib/api.js`, `config.js`), so a browser never shares a device row with
  the iPhone app.
- **Module redirects** (`web/vite.config.js`, matched on the *resolved* path like the
  phone's). The phone's three apply: `nav.svelte.js` becomes the phone router shim,
  `focus.js` the no-op shim, and `lifecycle.js` becomes `web/src/lib/lifecycle.js`.
  `WEB_SWAPS` turns phone-only machinery into inert stubs (`offline`, `homesnap`, `push`,
  `restore`). The desktop variants of `gestures.js`, `Sheet`, `TopBar`, `NavBar`, `Rail`,
  `carousel.js` and `DetailHero` keep the phone's exports and props.
- **Stylesheets.** `web/src/web.css` re-proportions the phone's stylesheets for a desktop
  window; after it, one file per owner in cascade order: `styles/look.css` (tokens' use,
  focus rings, states, type, the font), then `shell`, `ctx`, `home`, `pages`, `browse`,
  `player`. A generic rule lives in look.css, so a page's own file can refine it.
- **Shared markup can't grow.** A new element, attribute or `{#if __WEB__}` block in a phone
  component compiles into the phone bundle even when false. Web-only DOM work therefore
  lives in web-only modules started from `main.js` (MutationObserver / event delegation:
  `tiletips.js`, `ctxmenu.js` + `ctxmore.js` + `heromore.js`, `herofacts.js`, `roving.js`,
  `pagesa11y.js`), in web variants swapped in by REDIRECTS, and in `__PHONE__ && __WEB__`
  branches of component *scripts*. A shared phone screen may import a web-only module by
  relative path for such a branch; Rollup drops it from the phone bundle only if the module
  has no top-level side effects (no global reads either). A new static import between two
  shared phone modules can reorder the phone bundle even when tree-shaken — check the md5s.
- **Target** `es2022`. `phone/public` is shared (fonts, favicon). The service worker,
  launch images, manifest and touch icons are pruned from `web/dist`, because the web MVP
  has no service worker.
- **Tests.** vitest project `web` (`test/web/**`, phone redirects + `__WEB__: true`); ratchet
  project `web` (ceiling 0). e2e: tests with app `web` (`e2e/scenarios/80-web-routes`,
  `81-web-nav`, `82-web-overlays`, `83-web-quality`) drive the built web app on its own fake origin
  (`node e2e/run.mjs --grep '^web'`; see e2e/README.md "The web target").

## The shell (`web/src`)

- `App.svelte` is the desktop shell. It shows `WebNav` instead of the tab bar and renders
  sheets as popovers or dialogs. A route's screen mounts the first time it shows (a deep
  link no longer loads the hidden Home or grid underneath) and then stays mounted, so
  scroll and loaded data survive Back. It also hosts `WebPlayer` (always mounted: the
  `<video>` survives across playbacks), Login, the toast and the offline banner, and prunes
  zoom.js's origins (`keepOrigins`) with the focus memory. `WebPlayer.svelte` is imported
  statically: as a chunk of its own it took about 20 ms off Home's first paint at 4× CPU
  and put a late and a lost chunk in front of playback (tried and withdrawn, 2026-11-28).
- **One fixed bar.** `WebNav` is the only fixed or sticky bar, apart from the series' season
  bar (`top: var(--wnav-h)`; it scrolls with the page under 600 px of window height) and
  Search's field bar. Pages render the phone's `NavBar`, which the web swaps for
  `components/NavBar.svelte`: it draws nothing and publishes `{title, solid, onback,
  trailing}` for its route to `lib/pagebar.svelte.js`. WebNav renders the active tab's
  stack as a breadcrumb trail after the sections (Home · Movies · Shows):
  - A round "‹" is Back (`aria-label` "Back to Movies"), the first Tab stop after the
    sections; it calls the page's `onback`, else `pop()`. It carries the parent's name
    ("‹ Pulp Fiction", "‹ Search") unless the parent is the section lit beside it, and the
    trail leaves that section out for the same reason.
  - Earlier crumbs pop to their level; longer trails collapse to "root › … › parent".
  - Once the page has scrolled past its h1 (`solid`), its title joins, a button that
    scrolls to the top (`aria-current="page"`).
  - The trail is a size container: under 360 / 240 / 110 px it drops the earlier crumbs,
    then the title, then Back's words. Below 640 px the sections fold into a menu
    button, below 900 px the wordmark becomes the VR monogram, and under 420 px of height
    the nav is 48 px.
  - Search stands at the right, drawn as the field it opens, with its key ("/"); below
    1100 px it is its glass alone, and on Search itself (which has the real field) the lit
    section. It is an `<a href="/search">` like the sections.
  - The current section is white glass. Settings and My library belong to the
    account, so no section is current there and the avatar wears the ring.
- **Glass and scrollbar.** The nav's glass comes from an IntersectionObserver on a 24 px
  `.wtopmark` App appends to the active page scroller (no scroll-event reads). Search's
  field bar follows it (`.wapp:has(> .wnav--solid)`, `styles/browse.css`): no band behind the
  field while the page rests at the top, glass once it has scrolled; on the glass the
  field's fill steps up to `--surface-3` with a `--glass-line` hairline (the focus ring
  replaces the hairline), so the field stays told from the band. App measures
  that scroller's scrollbar into `--wnav-right` (the classic width, or a 12 px strip for an
  overlay thumb), so the nav never covers the scrollbar; page scrollers keep
  `scrollbar-gutter: stable`, so the content's right edge equals the avatar's.
- **Focus.** A forward navigation focuses the new page's `.screen` (`tabindex=-1`,
  `preventScroll`) unless focus is already inside it, so PageDown/Space/End scroll and a
  screen reader hears the page; a page that swaps its `<main>` keeps that focus. Back
  restores the element that opened the page (`takeFocus`). A modal opening or closing never
  moves focus here — the player and context menus hand focus back themselves, and a sheet
  doesn't hand it back when one of its rows navigated. Focus never rests on `<body>`:
  `lib/focusguard.js` notices a focusout with nowhere to go, or the focused element's
  removal (it watches the ancestors' child lists: Firefox fires no event for a removal),
  and a frame + 100 ms later, if focus is still on `<body>` and no sheet, modal, confirm,
  MODAL hold or context menu is up, focuses the shown route's `.screen`, or what had focus
  before the toast took it. That covers a Retry whose card unmounts on success, the toast's
  Undo, Esc on Search's empty field and a confirm answered No by the browser's Back. Every
  other hand-off goes first (ctx holds it off with `holdGuard()`). Page scrollers have scroll-padding
  for the nav (plus the season bar on a series), and App re-scrolls keyboard focus that
  still lands under a fixed or stuck bar.
- **Modality** (`lib/modal.svelte.js`). `.wapp` (nav + pages) is inert while a sheet is open
  or any key is held in `MODAL.holds`: `confirm` (an ActionSheet confirm; a route change
  answers it with No), `login` (the add-account Login: its first empty field takes focus,
  Esc cancels it), `ctx` (a context menu) and `player`. Release a hold before focusing
  anything inside `.wapp`.
- **Undo.** Ctrl+Z (⌘Z on a Mac) runs a toast's Undo, except while typing or under Login or
  a confirm; the button shows the chord (not under 480 px), and the toast pauses while focus
  is in it. On the web the toast's `role=status` region is never `aria-hidden`. Toast and
  offline banner are capped at the window width less 16 px; under 540 px the banner shows
  only its title.
- **Short and narrow windows** (200 % / 400 % zoom). Under 600 px of height the season bar
  scrolls with the page (`position: relative; top: auto`); it always ends where the nav ends
  (the overlay-scrollbar strip). A title page's text and Home's hero never leave the window's
  top, whatever the zoom: the first screen's row grows with them. Under 640 px the live download
  state drops its width floor; under 700 px a season's episodes are a list again (still
  beside name) and under 480 px the poster grids have the phone's three columns.
- Search's 19 genre cards fill their rows to the page's edge: a first row of wider ones and
  even ones under it, 5 + 7 + 7, 4 + 5 × 3 below 1500 px, 3 + 4 × 4 below 1100 px, 1 + 2 × 9
  below 700 px (column spans over `--cat-tracks`, `styles/browse.css`). The few other lists
  stand in one row from 760 px (taller cards with the name under the publisher's logo, from
  1280 px beside it), one below the other under it. A chart with movies and shows has a tab
  list; it and the All / Not in library / In library control share the heading's line from
  1000 px.
- `screens.js` / `sheets.js` hold the phone's registries, minus Downloads and the offline
  sheet. Settings is the web's own; it has no My library row (the avatar's menu is the one
  way there), no subtitle size row (the player's Audio & Subtitles panel is the one
  place that sets `SET.subSize`, with the subtitle on screen) and no Server row (the
  avatar's menu names the host, 'In this browser · host').
- `lib/urlsync.svelte.js` mirrors the phone router into the address bar and history:
  `/movies`, `/shows`, `/search?q=`, `/movie/<id>`, `/show/<id>`, `/item/<id>`,
  `/person/<id>`, `/lookup/<type>/<id>?t=<title>&y=<year>`, `/search/chart/<key>?t=`,
  `/settings`, `/my-library`. Back/Forward, reloads and deep links work (a genre chart
  without `?t=` is titled by its key; a deep-linked chart's eyebrow, its source, shows once
  the chart has loaded), and the player gets a history entry of its own, so
  the browser's Back closes it; Forward onto the entry of a player that has closed steps
  back over it. The tab title names the page from its h1 and follows it until it lands.
  A "Ready to watch" entry (`landed.items`) that was recorded while the tab was in the
  background renames it to `Ready: <title> · VibeReel` (`Ready: 2 titles · …` for several;
  `noteReady()` / `readyTitle()`), unless the player or Login is up: while the tab is in
  the background, until it is looked at (`visibilitychange` to visible) or the bell is
  opened. An entry that landed in a visible tab, or one loaded from storage at boot,
  never renames it; the bell's badge carries those. A show's unseen entry that gains a
  further episode while the tab is hidden renames it too (`noteReady()` keeps each unseen
  key with its count of episodes). With the browser's permission each such entry also
  gets a system notification (`lib/readynotify.js`: "Ready to watch", the title, for a
  show its episodes; tagged with the entry's key, so a further episode replaces it). A
  click brings the tab forward on the title's page (only the tab over the player or
  Login); looking at the tab closes them. The permission is asked once per browser
  (`reel.notifyAsked`), by the first Add (`addToLibrary()` in `src/lib/lookup.svelte.js`,
  before its first `await`, so the click still counts), and while the browser's question
  is open that Add's toast adds "Allow notifications to get a message then, as long as a
  VibeReel tab stays open". No service worker and no Web Push: a closed tab says nothing. For a landing to be noticed in the
  background, `App.svelte` keeps the activity timer up while the tab is hidden and no
  player or Login is over it, and starts it there for a tab that loaded in the background
  or whose player closed while hidden (one request at that start); `tick()` in
  `src/lib/activity.svelte.js`
  (`__WEB__` branches) decides: a hidden tab polls every 30 s while a grab is in the feed,
  and for 10 min (`ASKED_FOR`) after the user asked for a title (`boostActivity()`: an
  Add, a Get, a cancel), whose grab may not be in the feed yet when the tab is left; the
  landed check runs hidden too. A minute after the tab was hidden Chrome wakes its timers
  only once a minute, so the polls and the landed check each come up to a minute late
  (seen in e2e `8f-web-ready-tab`). With nothing in flight and nothing just asked for, and
  for the news feed, a hidden tab asks for nothing.
- `lib/newtab.js` gives the page-opening elements a link's gestures: Ctrl+click (⌘+click
  on a Mac), a middle click and Ctrl/⌘+Enter open the page in a new tab; the current
  page, its scroll position and its focus stay. Matched: `.tile[role=link]`, `.cast`,
  `.catcard`, `.detail__series` and the Details button of Home's hero; not a control
  nested inside (the quick-add "+", the ⋯), and not with Shift or Alt. The gesture arms
  an intent and lets the element's own click run; the next `push()` goes to
  `window.open(urlOf(…), '_blank', 'noopener')` instead of the stack (`setDivert` in the
  phone router, inside a `__WEB__` branch). A tile that looks its title up first is
  covered while the intent holds: 5 s, or until the next press, key, Back or Forward.
  The tiles are not anchors, so there is no "Copy link address" and no Shift+click
  window. A movie page's Show action is not matched: the action bar's buttons carry
  nothing a selector could tell apart.
- `lib/tabintent.js` holds that intent (`arm`, `disarm`, `take`) and `newTabItem(open)`,
  the menu item "Open in new tab": it arms the intent, runs the tile's own open and
  disarms, so the page that open pushes goes to a new tab. It is in the menu of every
  tile that is a link and has a menu, directly under the item that opens the page here:
  the Movies and Shows grids (after Open), pending tiles (`phone/src/lib/pendmenu.js`,
  after Open) and Home's Recently Added rails (after Go to movie / Go to show). The
  module imports nothing: the shared files reach it from `__WEB__` branches and the phone
  build drops it. Continue Watching tiles and the hero play, and have no such item.
- `lib/lifecycle.js`: switching tab or window leaves a playing video alone. Only `pagehide`
  stops playback, with Stopped sent as `keepalive`. Back after an absence of more than
  60 s, it rechecks the server and the token.
- `player/WebPlayer.svelte` maps the mouse and keyboard onto `src/lib/player.svelte.js`:
  - Space or K: play/pause. ← → or J L: ∓10 s. 0–9: jump to 0–90 %. ↑ ↓: volume.
    < >: slower / faster. M: mute. C: subtitles. S: skip intro/recap. E: the Episodes
    list. Shift+N: next episode.
    F: full screen. P: Picture in Picture. ?: the list of shortcuts.
  - Esc: closes the shortcut list, else a panel, else leaves full screen, else
    dismisses Up Next, else closes the player. In full screen the browser takes Esc
    itself and only leaves full screen.
  - Keyboard focus: the controls are `inert` (never `aria-hidden`) while hidden, behind
    a loading/error card and under the "?" list. Tab first brings hidden controls up,
    and keyboard focus inside them keeps them up. The player holds MODAL `player`. On
    close, focus goes back to whatever opened it (Trailer/Play button, episode row,
    Continue Watching tile), else to the page's main action (`player/focusnav.js`).
  - Popovers (tracks, chapters, episodes, speed) take focus on the selected option; ↑ ↓ Home End move
    within a column (↑ on the first row of the Episodes list reaches its season heading),
    ← → between Audio · Quality · Subtitles, Space/Enter choose, and
    closing gives focus back to the chip. The "?" list focuses its Close, traps Tab and
    lists only the keys that apply now (`shortcutRows`). The volume slider is 0–100 %
    with `aria-valuetext` and keeps ← → Home End; the position slider is a Tab stop.
    Error/stall cards focus Retry and name the title; feed errors name the HTTP status.
  - The key map is `player/shortcuts.js` (pure, pinned by
    `test/web/shortcuts.web.test.js`); it also feeds the "?" list. Keys that change
    nothing visible in the bar flash on the picture: play/pause, ∓N s (adding up
    while the key repeats), the volume %, the time a digit jumped to, the speed.
  - Mouse: a click on the picture pauses 250 ms later (a double click toggles full
    screen without pausing); the wheel over the speaker sets the volume by distance
    (`wheelSteps`: one step per notch or per 40 px of trackpad travel; remembered in
    `reel.web.volume`). A mouse drag on the scrubber maps 1:1 (the phone's fine
    scrubbing is touch-only). The controls and cursor hide after the engine's idle
    timeout or when the pointer leaves the window; the cursor stays over a loading or
    error card. Every button has a tooltip naming its key, above the scrubber for the
    bottom row; a keyboard-focus tooltip fades after ~2.4 s.
  - Finger (the site open in a phone's or tablet's browser): a tap on the picture shows
    the controls, the next one hides them, and neither pauses — that is the button's, as
    in the phone app; two quick taps on the left or right half seek ∓10 s. A finger's
    pointer leaves with the lift, before its click, so enter / leave / move are the
    mouse's alone.
  - A window too narrow for the bar (under 690 px, or 800 px with more than six controls
    after the clock) has it on two lines, transport over tracks and window buttons. Up to
    480 px a track chip opens its own list alone; up to 480 px of height the lists take the
    whole height, over the bar's end. Without a hovering pointer there is no volume slider
    and no "?"; without the Fullscreen API (an iPhone) no full-screen button.
    `e2e/scenarios/8p-web-touch-player.test.mjs` holds it at 393, 360 and 734 px.
  - Scrubber: a lighter fill and a hover preview (trickplay, chapter, time) follow
    the pointer. The bar's clock shows elapsed / total; a click flips it to time left
    and the time of day it ends ("−39:59 · ends 22:47", 24-hour, `endClock` in
    `src/lib/speed.js`, shared with the phone's scrubber: now + time left ÷ the speed,
    re-read every 15 s so it slides on in a pause). A trailer's time left keeps
    "/ total". The mode is remembered in `reel.web.clock`. The shared Scrubber's own
    time labels (on the phone a button for the same end time) are hidden here
    (`web.css`).
  - Speed: for a film or an episode, never a trailer, the bar has a text
    button with the current speed ("1×") before Episodes. It opens `P.panel = 'speed'`,
    a popover in the Chapters panel's shell with `SPEEDS` (0.5×, 0.75×, Normal, 1.25×,
    1.5×; `src/lib/speed.js` with `speedText` / `speedName`, the list the phone's player
    offers too) as a radiogroup; a pick applies and closes. `<` and `>` step through the
    list (`stepSpeed`, `player/shortcuts.js`) and flash the new speed. The `rate` state is written to the
    video's `playbackRate` and `defaultPlaybackRate` (loading a source, as the next
    episode or a quality switch does, puts the rate back to the default) and follows
    the element's `ratechange`. It is 1 again whenever the player closes: nothing is
    stored. At 1040 px and below the button is as wide as the round ones
    (`e2e/scenarios/8l-web-speed.test.mjs`).
  - Episodes (`player/EpisodePanel.svelte`, web only): while a library episode plays
    (not a trailer, not a title watched while it downloads) the bar has an Episodes
    button before Next episode; it or E opens `P.panel = 'episodes'`, a popover in the
    Chapters panel's shell headed "Season N" (the season's own name from Jellyfin once
    the seasons below have answered). It lists the playing episode's season from
    `/Shows/{id}/Episodes?SeasonId=…&IsMissing=false` (every row has a file), kept while
    that episode plays: number · title, runtime, "Now playing" or "Watched". Text only:
    stills and synopses spoil. The list arrives after the panel took focus, so the panel
    moves focus from its Close to the playing row. A click on another row sets `P.next`
    to it and calls `playNext(true)`: the engine reports where the episode was left and
    resumes or starts the one picked; a click on the playing row only closes.
    When `/Shows/{id}/Seasons?IsMissing=false` (kept while the show plays) names more
    than one season, the heading is a button with a chevron: it swaps the rows for the
    seasons (a radiogroup, the listed one ticked, the playing one captioned "Now
    playing"), and a season picked there is asked for and listed in the same panel,
    kept by season id; a season without a file says "No episodes yet". Focus waits on
    the heading while rows are swapped and moves to the ticked, playing or first row
    of the list that arrives
    (`test/web/player-episodes.web.test.js`, `e2e/scenarios/8e-web-episodes.test.mjs`).
  - The phone's Track/Chapter panels are popovers over the right end of the bar; a
    click anywhere outside closes them (on the picture without pausing). The Up Next
    card is the phone's, with its "Still watching?" hold after two episodes that
    rolled on by themselves (docs/ios/ARCHITECTURE.md): here a key, a pointer move
    or press on the player, or a media key is the presence (`playerTouched()`).
  - PiP: the button and P exist where the API does (Chrome, Firefox 156). There the
    `<video>` carries `disablePictureInPicture` while not in PiP, which hides
    Firefox's own "Pop out this video" toggle over the picture; our request lifts it
    first. While in PiP the in-page video is hidden and a card offers "Back to this tab".
  - Full screen is requested synchronously on the layer; a refusal (or a window manager
    that leaves the window small) toasts the reason.
  - The control row fits down to 800 px with everything an episode away from home shows
    (Chapters, audio, subtitles, the quality chip, speed, Episodes, Next, PiP, full
    screen) and the volume slider open: the chips drop their detail at 1430 px and
    below and are icons at 1230 px and below; at 1040 px and below the volume slider
    opens over the clock (which fades out meanwhile) instead of pushing the row, for the
    pointer and for keyboard focus only, so a click on the speaker does not keep the
    clock hidden. The clock on time left and its end is 34 px wider: with all nine
    controls (`.wplayer__time--ends`, nine after the spacer) the chips drop their detail
    at 1470 px and their words at 1270 px. The widths are measured in
    `web/src/styles/player.css` and pinned, in both clock modes, by the test 'web speed:
    with all nine controls after the clock the row fits the window from 1440 px down to
    800 px, also while the volume slider is open, …' of
    `e2e/scenarios/8l-web-speed.test.mjs`. `.wplayer` is `overflow: clip`.
  - Trailers: a failure keeps the player up with an error card (Retry · Open on YouTube ·
    Close; no tab opens by itself, the app is never navigated away) and the raw yt-dlp
    error goes to the console. A trailer that stops arriving gives up too: 30 s with
    neither the playhead nor the buffered end moving brings "This trailer stopped
    loading" (Retry from the position), and every request to reel-api has a 60 s deadline.
    An untagged trailer audio row reads "Original audio".
  - `player/stage.js` holds the pure pieces: `stageClicks` (a dblclick undoes only the pause
    its own first click fired), `stageTaps` (a finger's), `fullScreenStuck` (the "full screen didn't work" toast only
    when the window neither grew nor covers 85 % of the screen — Chrome scales innerWidth
    with page zoom but not `screen.*`) and `chipName` ("Subtitles: English", "Audio:
    English DD+ 5.1"). While an error card is up, the busy ✕ is "Close trailer" / "Close
    player" and out of the Tab order.

## The artwork and the pages (`components/Backdrop.svelte`, `styles/{home,pages,browse}.css`)

The look is the TV app's: artwork over the whole window, gold for the main action, the
keyboard's ring and the line of what you have watched, white glass for what is selected,
white for downloads.

- **One layer behind every route.** Home's hero and the title pages draw no picture. The web
  variants of `carousel.js` (`heroArt`) and `DetailHero` publish its URL under their route's
  key (`ART` in `lib/backdrop.svelte.js`; only the current publisher may take it away), and
  `Backdrop.svelte`, mounted once in `App.svelte` under the pages, draws the shown route's:
  - the picture at the top, masked into nothing at its foot, with the shades the text needs
    (left, top, foot; from the foot up under 900 px of width). Its opacity follows the
    page's scroll and it is hidden from 62 % of a window's height on;
  - under it the glow, the same picture drawn 12 px wide and stretched over the window, so a
    scrolled page is lit in the title's colours. `glowFor()` keeps it equally quiet for a
    night scene and a white poster; a grain keeps the gradients from banding.
- **From page to page** the next picture fades in over the last one. It isn't known at once
  (the page mounts, the item loads, the picture decodes), so the last one stays for up to
  200 ms and then leaves; the same picture (Home's hero → its title page) never moves. One the
  page had scrolled past goes at once.
- ⚠️ **`.screen` has `will-change: transform`.** The pages have no ground of their own, and
  under 1.5 device px per px Chrome paints a scroller without an opaque ground anew on every
  frame (it keeps subpixel text). Home down and up twice at 2048 × 1100, scale 1.25: 5.3 s of
  raster without it, 0.05 s with it, 2.3 s in the version before.
- **Surfaces** (`--surface-1…3`, `--glass`, `--selected`) are white over the page, so the glow
  comes through. What floats (popovers, dialogs, menus) is `--panel`, solid.
- **First screens** (tokens in `web.css` §1): Home's hero (`--hero-h`) leaves one whole rail
  under it, a film's page (`--backdrop-h`) the head of its cast, a show's
  (`--backdrop-h-show`) its seasons and the first row of episodes. The text stands at the
  foot of that height in one grid row, so whatever its length nothing below it overlaps.
  `DetailHero` reports the heading's foot as its height, which is where the title joins the
  trail.
- **Home's hero** says what the TV's says: facts, badges and synopsis come from
  `components/HeroFacts.svelte`, which `lib/herofacts.js` mounts into the shared text column
  when Home announces its title (a `vr-hero` event from its `__WEB__` branch); home.css orders
  the column. The Recently Added headings are links to /movies and /shows (`Rail.svelte`).
- **Title pages** (one CSS `order`, the DOM is the phone's): title or logo, year · runtime ·
  rating · certificate with genres and badges on the same line, synopsis, resume line,
  buttons, note. From 1200 px a film's facts stand at the right, foot to foot with the text,
  on a soft shade of their own; below that they follow the cast.
- **Episodes** are cards, still on top, as many a row as fit at `--still-w`; name, number ·
  length · state, two lines of synopsis. A click plays, as on Continue Watching.
- **Movies / Shows**: title, count, sort, Unwatched and Genre on one bar that sticks under the
  navigation (from 760 px; it spans the grid's rows, which is what a sticky grid item can
  travel over). Genre opens `sheets/Genres.svelte`, a list under its control: a click filters
  the grid at once and the list stays up, so a second genre is one more click.
- **Person**: portrait at the left, sticky, everything else beside it (from 900 px).
  **My library**: the titles as cards side by side.

## Look (`styles/look.css`, `lib/tiletips.js`)

- **Focus rings, one language.** A 2 px solid gold outline 2 px off the edge
  (`--ring-w`, `--ring-gap`, `--ring`); gold-filled controls wear `--ring-on-gold` (the light
  text colour); list items (`.row`, `.notif`, `.ctx__item`, `.option`) ring inside their
  edge, because `.list` / `.ctx__menu` clip; Settings' invisible `<select>` rows ring the
  row (`:has()`); fields ring their box; tiles and episodes ring their art (a background gap
  + gold); the position slider rings its thumb. Other code makes things focusable;
  look.css makes them visible. The forced-colors block is the last thing in look.css; the
  selected set uses `Highlight` / `HighlightText` there, hover included.
- **States.** Hover is one `--hover-tint` overlay (.08, a background-image) on controls and
  interactive rows, `--hover-tint-media` (.16) on glass over artwork or video (the hero's
  group, the nav's back pill, a tile's ⋯, the player's controls and cards), a light ring
  (`--hover-ring`) on artwork, which grows a little, brightness only on gold fills. Lane files
  add no hovers of their own, and only interactive rows get the pointer
  cursor and the tint. `:active`
  scales button-like controls to .97 (rows take `--surface-press`). Selected is white glass
  (`--selected`), in a list a gold tick beside it. Watched is a gold check on a dark disc.
  Disabled is `--disabled-opacity`
  (0.4). `html.wscrolling` (tiletips.js, from the first scroll event to 150 ms after the
  last) drops the tile hover lift; so does reduced motion. A forced-colors block keeps tile
  focus, switches, the selected option and progress fills in system colours.
- **Type.** Six UI sizes, tokens in web.css §1: 12 micro, 13 caption, 14 tile / callout /
  small button, 16 body / button, 20 headline, 24 heading — all `calc(N * var(--tu))`.
- **Font.** Inter 4 (variable, latin + latin-ext subsets, SIL OFL) is bundled in
  `web/src/fonts` as `'Inter VR'`; `--font-ui` lists `-apple-system`/`BlinkMacSystemFont`
  first, so macOS keeps SF and never downloads it, while Linux and Windows no longer fall
  back to DejaVu Sans / Arial. `web/index.html` preloads the latin file (Vite resolves the
  hashed name), so the nav doesn't jump on a cold load. `web/vite.config.js`'s `fontLicense`
  plugin appends the OFL to the web build's LICENSES.txt only.
- **Tooltips.** `tiletips.js` gives icon-only buttons outside the player their
  `aria-label` as a native title (never over a markup title) and cut-off tile captions —
  one line or the grids' two-line clamp — their whole text. An icon-only control needs a
  good `aria-label` and nothing else.
- **Confirm.** The phone's ActionSheet confirm is a 460 px desktop dialog: title and message
  left, Cancel then the action as pills in one row (CSS `order`; `lib/confirmtab.js` walks
  Tab / Shift+Tab through the answers in that drawn order and keeps Tab in the dialog). It is
  capped to the window and scrolls; under 420 px tall it hangs from the top and only the
  question scrolls.
- **Progress rings** use `calc((1 - var(--p)) * 100px)`: Firefox rejects the phone's unitless
  dashoffset and drew every ring full.

## Context menus and the ⋯ (`lib/ctxmenu.js`, `lib/ctxmore.js`, `lib/gestures.js`)

The phone's ContextMenu is reused unchanged and turned into a desktop menu by a web-only
layer. The web `longpress` wrapper — the hook on every Tile, EpisodeRow and season pill —
opens it on a right-click, on Shift+F10 / the Menu key and from a visible ⋯, and records
where the open came from. Holding the mouse button opens nothing (the phone's press-and-hold
is not wired on the web): a click of any length stays a click.

- **Placement:** at the pointer, or against the ⋯ / the source for a keyboard open,
  flipped at the edges and clamped to an 8 px margin. No lifted preview and no blurred
  scrim on the desktop. The Library's sort chip opens its menu the same way (a click or
  Enter; `roving.js` notes the open, so the menu hangs under the chip, the chip carries
  `aria-haspopup=menu` / `aria-expanded` and takes focus back): a click on a sort
  applies it; under a break the menu lists the two directions of the current sort
  ("Newest first" / "Oldest first"), the one in use checked.
- **Keys (WAI-ARIA menu):** focus on the first enabled item; ↑ ↓ wrap, Home End,
  type-ahead; Enter / Space activate; Esc and Tab close and give focus back to the source
  (or, when an item removed it, to its neighbour). MODAL `ctx` while open.
- **The ⋯:** on tiles a round button at the art's top-right (dark, no `backdrop-filter`: on a
  touch screen every tile shows its own), shown on hover / focus-within,
  `tabindex=-1` (the tile advertises Shift+F10 in `aria-keyshortcuts` and its description);
  on episodes the same button on the still, a Tab stop (the keyboard path to a pending row's
  Cancel), always visible where they are a list; after
  the season pills, one for the selected season; in Home's hero, one after Details (below).
- **Tiles** that open a page are `role=link` (Continue Watching tiles play, and stay
  buttons) and open in a new tab by a link's gestures (`lib/newtab.js`, above) and by
  their menu's "Open in new tab" (`lib/tabintent.js`, above);
  `aria-describedby` carries the sub line, badges, rank, Queued and Watched.
  Enter / Space on a native control inside a tile or row (the quick-add "+", the bell's
  Get, a ⋯) stops at that control.
- **Play on a poster (`lib/tileplay.js`, look in `styles/browse.css`).** In the Movies and
  Shows grids, in Home's two Recently Added rails and on the library matches of Search a
  tile of a title in the library gets a round gold Play button (36 px, the art's
  bottom-left, above the resume bar) on hover / focus-within; it is made on the first
  pointer or focus entry, named "Play X" / "Resume X" (its tooltip, `lib/tiletips.js`), and hidden under `(hover: none)`.
  A click on it moves focus to the tile (the player gives it back there) and starts the
  title; the rest of the tile still opens the page. Keyboard: where the tile has a menu
  (the grids, Home) the button is `tabindex=-1` and the same action is the menu's first
  item ("Resume" / "Play"); Search's tiles have no menu, so there the button is the Tab
  stop after its tile (`tilePlay`'s `tab` argument, the ring of `.tile__add` in
  `styles/look.css`), Enter / Space on it plays, and `gridkeys.js` moves on from it as
  from its tile. The module decides and plays (`playLabel`,
  `tilePlay(root, selector, itemOf, gone, tab)` → `{ play, relabel, stop }`): a movie
  resumes past 30 s unless watched, a show plays its NextUp episode (no NextUp → its
  page); no button and no item on a pending tile or a show with nothing left to watch,
  no button on a title to add. The screen's `__WEB__` branch (Library.svelte,
  Home.svelte, Search.svelte) gives the tiles' selector and resolves a tile to its item:
  by its place in the grid (in Search the library matches lead it), on Home by the
  rail's name and the cell's place after the pending tiles; Home and Search check it
  against the tile's name. It calls `relabel()`
  when its items change, so a button that exists says what a click does now. While the
  title (for a show: the series and its next episode) loads, and then while PlaybackInfo
  is out (`startSettled()` in `src/lib/player.svelte.js`, the web build's handle on the
  last `play()`), a wait longer than 300 ms sets `data-starting` on the screen and the
  shown button turns into a spinner; a second click in that time does nothing. It ends
  when the player is up or the start failed. `exitPlayer()` returns to the screen under the player, where
  it was, when that is a Library root or the Search root (its `__PHONE__ && __WEB__`
  branch), and to Home through `returnHome()` when it is Home, instead of opening the
  title's page.
- `gestures.js` also makes `pullStretch` a no-op: a desktop scroller never rubber-bands.

## Keyboard patterns and live regions (`lib/roving.js`, `gridkeys.js`, `roving-live.js`)

- Every `role=radiogroup` / `role=tablist` outside the player and context menus has one Tab
  stop (the selected option); arrows move and select (radios all four, tabs ← →), Home /
  End. Tab lists get `aria-controls` → a `role=tabpanel` (the season's episodes, the person's
  grid). The Accounts radios only move focus (a pick switches account).
- `.grid`s and a season's episodes get 2-D arrows by their computed columns (Home / End per
  row, Ctrl+Home / End for the grid; ↑ ↓ cross into the next grid on the page). Tiles and
  episodes stay Tab stops.
- Rails: ← → step between a rail's cells (tiles, Home cells, cast members); Tab onto a
  half-visible cell glides it into view as ← → do. A mouse pages a rail with the edge
  paddles over its track: dimmed at rest, full while the pointer is over the track,
  `tabindex=-1`, the rail's name in their `aria-label` (tiletips.js shows it as the
  tooltip); none at the end the track has reached. The rail's head carries no buttons
  (the ◀ ▶ there did the same job and went on 2026-11-28).
  Region names include the sub line.
- The genre list (the Library's Genre chip) lands on the picked genre (else All). Home has a
  visually hidden h1 "Home"; the slides' titles are level-2 headings.
- Two live regions on `body`: an error card's title and reason are said once (its
  `role=alert` is removed, so Retry doesn't chatter); Search's count, with the note of a kind
  whose lookup failed (`.srch__note`, between the count and the grid), goes through the polite
  one, and Search's h1 is a visually hidden one (the page shows no title).
- `gridkeys-slices.js`: long Library and Chart grids mount in idle-time slices (≤ 8 ms) plus
  a frame slice only when the viewport nears the end, instead of a slice every frame. A cold
  first page waits ≤ 1 s for the activity feed's first answer, so downloading titles are in
  the first paint (no grid-wide shift when the pending tile lands).
- Library / Chart / Search empty and error states sit in the page flow, below the chips.
- The Library's chip row has no edge fade: the phone masks `.lib .chips` over its gutter
  because the row scrolls there; `styles/browse.css` resets the mask (the row fits a wide
  window, and the fade would dim a focus ring that reaches into the gutter).
- A Library tile's caption follows the sort, as on the phone (shared
  `phone/src/lib/sortsub.js`): the runtime under Runtime, "year · ★ rating" under Rating,
  the year otherwise. `e2e/scenarios/8b-web-sort-caption.test.mjs`.
- A show that is partly watched reads "6 episodes left" ("1 episode left") instead of the
  year (the phone's narrow tile reads "6 to watch", folded with `__WEB__`), except sorted by
  First aired (sort id `year`), where the year is what the grid is ordered by and stays on every tile
  (Runtime and Rating keep their value too). The condition is the one under which
  `Tile.svelte` draws the progress bar
  (`UserData.PlayedPercentage` and not `Played`) plus `UnplayedItemCount > 0`, so bar and
  count appear together; a show not started or watched keeps the year, a tile with a
  download in flight its download caption. The count is the list's own `UserData` (no
  request, no field). `test/web/sortsub.web.test.js`, the second test of
  `8b-web-sort-caption.test.mjs`.
- Search has one layout: `Search.svelte`'s `searching` is always true under `__WEB__`, so
  the field is the sticky head of the page under the navigation, with the charts or the
  results below it, and there is no large title. Focus, blur, Esc and Tab move nothing
  (the phone's search mode and its `morph()` animation don't run). No iOS Cancel; Esc
  clears the query, or on an empty field hands focus to the page; Enter keeps the cursor
  in the field, and so does scrolling the results (the phone's scroll-blur, which puts
  the keyboard away, is behind `!__WEB__`). The results return to their top when a
  keystroke changes the query (`onInput`), not when an answer lands: the titles to add
  arriving, or Enter on the query already shown, leave the scroll position alone.
  `e2e/scenarios/87-web-search.test.mjs` holds the positions, the focus and the scroll.

## Home hero (`styles/home.css`, `lib/heromore.js`, `lib/cworder.js`)

- One still title: Home.svelte's `slides` keeps only its head on the web (the first
  Continue Watching item, a title in progress or a next episode, whichever was watched
  last; else a newly added unwatched title), so there is no auto-advance, no drag, no dots
  and no Pause/Previous/Next.
  Resume/Play and Details are its controls;
  the other titles are the rails below. `pagesa11y.js` drops the shared markup's
  `aria-roledescription="carousel"`: the hero is a plain "Featured" region.
- The heading is the title's logo where Jellyfin has one, here and on the title pages (the phone's
  `TitleArt.svelte`; the `h1` keeps the name). Its size grows with the window: `--logo-side/-w/-h` in
  `styles/home.css` and `styles/pages.css`.
- The hero's title is not repeated below it: Home.svelte's `rail` (shared with the phone) is
  `resume` without the item of the hero's `cw` or `next` slide, so that title has no cell,
  and the rail is not there at all when it was the only one. The tile's menu
  moved to the hero: `heromore.js` appends a glass ⋯ after Details while the hero resumes a
  title or plays a next episode (the markup's `.hero__progress` row; a Tab stop, "More
  actions for <title>") and takes a right-click / Shift+F10 on
  the hero's text; it dispatches `vr-heromenu` on the page, and a `__PHONE__ && __WEB__`
  effect in Home.svelte opens the `cw` menu for `slides[0]` without its "Go to show / movie"
  (`menuFor(…, hero)`: Details is the button beside the ⋯). After Remove from Continue
  Watching the rail's next title is the hero (its cell shrinks out of the rail) and
  focus lands on its ⋯. The phone's ways to that menu, its own ⋯ in the markup (a
  `!__WEB__` block the web build drops) and a hold on the hero's text (`heroPress`, a
  no-op action in the web build), are not on the web.
- One Continue Watching rail, no Next Up rail: Home.svelte's `paintWeb` merges the next
  episodes of the other shows being watched (/Shows/NextUp) with the titles in progress
  in `resume` and leaves `nextUp` empty; `nextIds` tells the two apart. The order is what
  was watched last (`web/src/lib/cworder.js`, `byRecency`): a title in progress by its
  `UserData.LastPlayedDate`, a next episode by the date its show had an episode played
  last, from one more request in the web build only (`U.played`: played episodes,
  DatePlayed descending, Limit 16; the next episode's own UserData carries no reliable
  date). Both lists come newest first, so it is a stable merge; where either date is
  missing (the request failed, a show not among the 16) the titles in progress go first.
  `played` is reloaded with `resume` and `nextup` (load, the player closing, `c.played` in
  onLibraryChange). A next episode
  has no progress bar, the caption "S1 · E4 · 45 min" and the same menu, whose "Remove from
  Continue Watching" hides it until the show's next episode is another one
  (`hideFromHome('nextup')`). The rail's captions keep the hero's long form ("1 h 4 min
  left", "S1 · E2 · 23 min left"; Home.svelte's `short` is `dur` in the web build), where
  the phone's narrower tiles take the compact "1h 4m left".
- The hero is the rail's first title: a next episode when its show was watched after every
  title in progress, or when nothing is in progress (slide kind `next`, made in both
  bundles). Eyebrow
  "Next episode", the show's name, the episode's name, "S1 · E4 · 45 min" in the
  `.hero__progress` row without a bar, Play (the `cw` path: `playFromHome`), Details and
  the ⋯ with the next episode's menu. Remove from Continue Watching hands the hero to the
  rail's following title. Mark as watched refreshes `played` (onLibraryChange), so that show
  becomes the one watched last: its following episode, when it has one, is the hero, else
  the rail's following title. Marking a title in progress that is an episode watched does
  the same: its show's next episode moves to the head. A newly added title is the hero only when
  there is neither a title in progress nor a next episode. The phone makes this slide only
  with nothing in progress and keeps its own Next Up rail.
- Requested titles lead Recently Added while they download: Home.svelte's `pendMovies` /
  `pendShows` (shared with the phone; computed while Home is `active` and loaded, a hidden
  Home keeps its tiles) are the activity groups no tile of that rail claims
  (`unclaimedGroups`) and Jellyfin does not have. The rail is only the 16 newest, so each
  unclaimed group is looked up once with `findJellyfin` (an upgrade or a new episode of an
  older title resolves and is never drawn; a failed lookup is repeated with the next feed).
  The tile is the grid's pending tile (dimmed, ring or Queued) with the grid's caption,
  `downloadOf(g).sub` of Library.svelte: a show's season and episodes ("S1 · 3 episodes"),
  a queued movie "Waiting for a slot", a downloading movie its time left ("1 h 11 min
  left", the percent without one), else the status word; a problem alone keeps Home's
  "Problem: <reason>" (`tileStatus`), which the grid cuts to "Problem". The poster already
  shows the status, so the caption does not repeat it; the name carries it,
  "<title>, <status>" (a downloading movie "<title>, <status>, <time left>"). It opens
  `/pending/<key>` and has the grid tile's menu
  (`phone/src/lib/pendmenu.js`: Open · Open in new tab · Cancel download…, by ⋯, right-click and Shift+F10;
  dimmed while its cancel is in flight). A rail with no library title yet is drawn for its
  pending tiles alone. `components/Rail.svelte` keeps a track that rests at its start there
  when tiles are added (scroll snapping would follow the old first tile).
  A requested title that is also in Trending shows the same caption on its Trending
  tile; that tile's name stays the title (the `trending` snippet passes no label).
  `e2e/scenarios/89-web-home-pending.test.mjs`, `test/web/home-pending.web.test.js`.
- The hero is a grid: the text sits in one cell at its foot, with `padding-top` =
  nav + 8 and `min-height: var(--hero-h)`, so it grows past `--hero-h` only when the text
  needs it (a 320 px window); primary buttons get their 184 px minimum from 640 px wide.
- The text column sits on the page gutter (`max-width: min(760px, 52vw)`); the hero height
  floor is `min(480px, 78svh)` so 200 % zoom shows the first rail.
- Its picture is window-sized (below) and `Backdrop.svelte` loads it at `fetchpriority=high`;
  nothing loads while Home is hidden.
- `[hidden] .home__rail { height: 0 }` keeps Svelte's slide from building NaN keyframes on a
  hidden route.

## Title pages (`lib/pagesa11y.js`, `phone/src/components/detail/weberror.svelte.js`)

- `pagesa11y.js` (a MutationObserver) makes every `.btn--status` a progressbar named
  "Download" (value, value text, not disabled), names the pending page's Cancel "Cancel
  download" and hides avatar initials from names.
- `weberror.svelte.js` mounts a full-page LoadError over a page when a URL-born lookup has no
  metadata, or a person and their filmography both failed.
- Script branches: Login's error is `role=alert`, tied to its field (`aria-invalid`,
  `aria-describedby`); Overview's "more" is its own button; My library's Delete and
  LookupDetail's Add leave focus on the neighbour / the new status.
- From 1200 px a movie's or episode's Details (makers, tracks, file) stand beside its text
  column instead of below the cast and the rails, where the DOM has them (`pages.css`).
- The Watched pill of a movie, episode or show page names what a click does while it is off:
  "Mark as watched" (neutral), then "Watched" (gold, `aria-pressed=true`). The action's label
  in MovieDetail and SeriesDetail, the same words on the phone (since 2026-11-28).
  The pills keep their words on one line and the row wraps in a narrow window (`web.css`).
- A show's action row on the web ends in "Restart S1 · E3" while the episode Resume would
  continue is in progress (the web branch of SeriesDetail's `actions`): it plays that episode
  from 0 and names it, because a bare "From start" read like starting the show over. The
  phone's row has the same action under the shorter caption "Restart E3", before Download
  (the phone branch). Any episode in progress is also started over from its row's menu,
  "Play from beginning" (`e2e/scenarios/88-web-restart.test.mjs`, on the phone a long press:
  `5d-phone-restart.test.mjs`). A movie's page keeps its From start.
- A movie or episode page says when the title ends if the gold button is pressed now, at
  Normal speed: "ends 22:41" after the runtime in the meta line, or for a title in progress
  "1 h 4 min left · ends 21:58" in the resume line, counted from the spot Resume starts at
  (the `__WEB__` branches of MovieDetail's meta parts and `resumeLine`, `endClock` of
  `src/lib/speed.js`). One timer, set to the moment that end's minute turns, keeps it moving
  while the page is mounted. The phone shows the same time on its gold button instead ("Play ·
  ends 22:41", `btnEnds`, folded to '' here) (`e2e/scenarios/8m-web-ends-at.test.mjs`).
- A running show whose every episode is watched says above its title when the next one
  airs: the clock badge "Next episode airs 3 Dec 2026" in the head's eyebrow line
  (SeriesDetail's `airsNext`, shared with the phone; not while an episode is downloading or
  one that aired after the library's last has no file yet).
  The line is held, empty, from the first paint for a running show whose every episode is
  watched, so the title does not move when the date arrives; a show with an episode left has
  no line. Under it the gold button, which then starts an episode already watched, reads
  "Play again S1 · E1" (both clients). `e2e/scenarios/8c-web-airing.test.mjs`.
- Long titles wrap anywhere; the title column is 22ch (34ch and three lines for a long one);
  the season bar's glass sits on `.detail__pills` itself (0.94 alpha when pinned). Settings'
  pickers use Chrome's customizable select (`appearance: base-select`) for a dark menu.

## Window-sized images (`pickSize` in `src/lib/api.js`)

`pickSize(px, steps)` returns the smallest step that covers `px` CSS pixels at the window's
devicePixelRatio (within 10 %), else the largest. It is only called from `__WEB__` branches,
so the TV and phone bundles drop it. Steps: Jellyfin backdrops `[1920, 2880, 3840]` (Home,
title pages, the player's loading card), episode stills `[320, 640]` (a card is up to 18.5 %
of the window wide), person photos `[280, 560]`, TMDB posters `w342 / w500 / w780` (TVDB original above 342). TMDB backdrops on
lookup/pending pages paint `w1280` first and swap in `original` after `decode()` above 1440
device pixels. Jellyfin resizes a picture on the first request for a size (1.4 s for a 2880
backdrop, measured over the library) and drops it again after 30 days, so the NAS asks for
every title's backdrop at 1920 and 2880 once an hour (`prewarm-artwork`, in its NixOS
config). A change of these two sizes or of `imgUrl()`'s quality has to be made there too.

## Hosting: `reel.kirill.es`

One address for every device. The NAS's nginx picks the build by User-Agent: iPhones and
Android phones get the phone app (`/var/lib/vibereel-phone/current`), everything else, iPads
and tablets included, this one (`/var/lib/vibereel-web/current`, a symlink to
`releases/<stamp>/`). An iPhone that asks for the desktop site gets it. Jellyfin is at `/jf`,
reel-api at `/ml`, and every unknown path falls back to `index.html`. The nginx/ACME/tunnel
configuration lives in the NAS's NixOS config, not in this repo. It has to compress
`application/vnd.apple.mpegurl`: Jellyfin doesn't, and the playlist of a long re-encoded film
is 8 MB (0.2 MB compressed).

- **`/sw.js`** differs by device too. The phone's service worker serves the app from its own
  cache, so a browser that once got the phone app would keep it. `web/sw.js` is what such a
  browser finds when it looks for an update: it drops that cache, unregisters and reloads.
  Signing in and settings stay (localStorage).
- **At home**, an AdGuard Home DNS rewrite points the name at the NAS. nginx terminates TLS
  with an ACME certificate, so the LAN path has no Cloudflare in it.
- **Away**, a Cloudflare Tunnel carries the name, open to everyone. Jellyfin's sign-in is the
  only one, and Jellyfin alone would hand films, subtitles and pictures to anyone who knows an
  item's id. So on the tunnel nginx asks Jellyfin who is there (`/Users/Me`) before anything of
  `/jf` but the sign-in, and passes on only the calls the apps make.
  ⚠️ **A new Jellyfin call in the app has to be added to that list** (`$jf_allowed`), or it
  works at home and answers 403 away. Pictures carry no token; they go by a cookie that nginx
  sets on the first signed-in answer.
- **`/net.json`** answers `{"via":"lan"}` or `{"via":"tunnel"}`. the phone's `lib/net.svelte.js`
  keeps the streaming quality per network (localStorage `reel.web.qualityBy`): home (`lan`, or no
  `/net.json` as on the dev server) and away (`tunnel`) each hold their own pick, else
  Original at home and 8 Mbit/s away. At start, and when the tab comes back after more
  than a minute on the other network, that value becomes the engine's cap
  (`setQualityCap`); a running stream keeps its cap. Every explicit pick goes through
  `pickQuality()` for the current network: Settings, the slow-link "Switch to …" button,
  and (watched at the DOM edge, since the panel is the phone's) the player's Quality
  column. `NET` (`via`, `cap`) is reactive for Settings, whose Streaming foot names the
  network a change applies to.
- reel-api's request guard needs the name in `allowedHosts`, and nginx must pass `Host`
  through.

## Playback path

`src/lib/player.svelte.js` is the same engine as on the TV and the phone. In the web build
it differs in two places:

1. **`webProfile()`** (`src/lib/tracks.js`) builds the DeviceProfile from
   `MediaSource.isTypeSupported` probes (`webCaps()`), because what counts is what an fMP4
   SourceBuffer accepts. Measured on Linux:
   - **Chrome 154:** H.264, AV1, VP9, AAC, Opus, FLAC. No HEVC, AC-3/E-AC-3 or Dolby Vision.
   - **Firefox 156:** the same, plus HEVC Main/Main 10.

   How the profile uses that:
   - **DirectPlay:** progressive MP4 only, and only for the file's default audio track.
     Browsers have no `audioTracks`, so any other pick turns DirectPlay off.
   - **Everything else:** Jellyfin's HLS remux, video copied where the browser decodes it.
   - **Forced encodes:** H.264 is listed first, so HEVC on Chrome, the quality cap and
     burn-in all encode H.264.
   - **Audio:** AAC 5.1 at most. DTS, TrueHD and E-AC-3 become AAC.
   - **HDR:** claimed only on an HDR display (`video-dynamic-range: high`). DV profile 8
     plays as its base layer.
2. **`src/lib/jfhls.js`** feeds that HLS into a MediaSource through `segfeed.js`. Firefox
   has no HLS player, and Chrome's is not one to build on. The feed:
   - feeds Jellyfin's VOD media playlist `main.m3u8` (it reads `master.m3u8` once, as
     text, for the codec string — never plays it) and fetches the segments around the
     playhead;
   - at a resume point fetches the segment there before the init segment. A request
     for the init segment alone starts Jellyfin's job at 0:00, and the segment then
     made it start a second one: every resume, audio switch and Retry waited for both;
   - has a video that Jellyfin re-encodes cut into 1 s segments instead of 3 s ones,
     and no larger than the screen the window is on (1080p, 1440p, above that the
     file's own size). `streamUrl()` adds that to Jellyfin's URL, going by its
     `TranscodeReasons`. A copied video keeps the URL: with a `MaxWidth` Jellyfin
     would re-encode a wider file it can copy. Two of the short segments are on their
     way at a time, so that their round trips don't eat into the buffer;
   - rewrites a `dvh1` sample entry to `hvc1`;
   - writes each fragment's real start back into the playlist after a job restart;
   - stops the server job (`DELETE /Videos/ActiveEncodings`) when it ends.

   libpgs is its own lazy chunk in the web build (`loadPgs()` → a dynamic import).

   One feed runs at a time. Retry, an audio switch, a quality pick and the next episode
   each open a new feed, and the old one's job is stopped. Progress reports, markers,
   trickplay, Up Next and text/PGS subtitles all run as for any Jellyfin stream. Only the
   `<video>` src is the feed's blob URL.

   An iPhone has no `MediaSource`, only `ManagedMediaSource`, and WebKit keeps that one
   closed (no `sourceopen`, no error) until remote playback is off on the `<video>`. So
   for a managed feed `startPlayback()` sets `disableRemotePlayback`, as it does for
   trailers and pending streams on the phone. Without it the feed asks Jellyfin for
   nothing and the "never started" card comes up after 60 s. The price is AirPlay: an
   iPhone on this build has none for library titles.

Watch-while-downloading uses reel-api's live HLS (`livehls.py`) with `codec=aac` on every
call. Desktop browsers decode no AC-3/E-AC-3, so the server copies AAC and encodes the
rest to AAC.

## Dev server (`web/dev/plugin.js`, serve only)

- `/jf` and `/ml` are proxied to `VITE_JELLYFIN_URL` / `VITE_MEDIALIB_URL` from
  `.env.local`.
- `/?devlogin` signs in with the gitignored `phone/.devcreds.json`
  (`phone/dev-chrome.sh login` writes it), served at `/__devcreds`.
- **Playback guard:** `PlaybackInfo` and `Sessions/Playing*` answer 403, so nothing
  records a play on the real server. `REEL_DEV_ALLOWPLAY=1` lets them through, but then
  snapshot and restore the UserData of everything played.
- `REEL_DEV_READONLY=1` blocks every non-GET except sign-in and trailers.
- `REEL_DEV_NET=lan|tunnel` makes `/net.json` answer like the NAS.

## Deploy (`web/deploy.sh`)

```sh
./web/deploy.sh                 # build + publish + verify
NO_BUILD=1 ./web/deploy.sh      # publish the existing web/dist
```

`NAS` (ssh target), `WEB_ORIGIN` and `WEB_IP` come from `.env.local` or the command line.
The deploy is atomic, like the phone's:

1. rsync into `releases/<stamp>/`, hard-linking unchanged files from the live release.
2. md5-check the staged tree, then swap `current` with a rename. The last 3 releases are
   kept.
3. Verify through the real name pinned to the NAS's address, so Cloudflare is not involved: `index.html` and every script and stylesheet it references must
   md5-match. A deep link must return `index.html`, and `/net.json` must answer (these two
   only warn).

Exit 0 means the origin serves this build. The NAS-side module must exist before the first deploy.
