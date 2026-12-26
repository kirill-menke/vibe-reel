# The kirill.es demo (local-only data)

The iPhone app, unchanged, on a snapshot of the real library with no server behind it. Every
title plays its trailer instead of the film. kirill.es/projects/vibe-reel shows it inside its
phone frame. The same snapshot also yields the TV screenshots shown there.

| Piece | What |
|---|---|
| `snapshot.mjs` | real Jellyfin + reel-api → `$DEMO_DATA/library.json` + `img/` + `ml/`, **GET only**. Stripped: file paths and release names, user data, server ids, chapters, trickplay, unused fields. Adds `EXTRAS` (titles the demo has and Jellyfin doesn't, from reel-api's metadata) and `TRAILERS` (YouTube ids neither TMDB nor reel-api found) |
| `upright.mjs` | the upright picture without lettering that each title's page and Home open on → `img/<id>-Upright.webp`: the app's own code chooses from what Jellyfin lists (**GET only**), `PICKS` overrules it |
| `trailers.mjs` | each title's trailer, yt-dlp → H.264 480p CRF 28 + AAC 96k faststart MP4 (`media/<item id>.mp4`, ~7 MB), `media/index.json` (YouTube id, duration, resolution) |
| `vite.config.js` | the phone build (its module redirects, `__PHONE__`) + the web build's stubs (offline, Home snapshot, push, restore) + `src/stubs/swupdate.js` + `src/trailerstream.js`, `node:*` → `src/shims/`, one line added to `play()` (`demoResume`), and `$DEMO_DATA` copied next to the bundle |
| `src/boot.js` | the entry: service worker, data, sign-in to the demo account (localStorage), fetch patch, then `phone/src/main.js` |
| `src/world.js` | snapshot → the e2e fakes' world (`e2e/server/seed.mjs` shape) + the made-up watch state (`RESUME`, `WATCHED_TO`, `WATCHED_MOVIES`) |
| `src/routes.js` | what the demo answers differently from the e2e fakes: PlaybackInfo is the trailer (positions scaled between trailer and film), reel-api's trending/charts/news/metadata from the snapshot, adds and deletes refused |
| `src/fake.js` | `e2e/server/jellyfin.mjs` + `reelapi.mjs` in the page, behind `window.fetch` (`<base>jf/…`, `<base>ml/…`); everything else outside `<base>` is refused |
| `public/sw.js` | artwork (`jf/Items/<id>/Images/<Type>`) → `img/<id>-<Type>.webp`, upright pictures (`jf/t/p/<size>/<id>.webp`) → `img/<id>-Upright.webp`, video (`jf/Videos/…/stream?mediaSourceId=<id>`) → `media/<id>.mp4` |
| `src/device.js` | with `?frame` (kirill.es's iframe): status bar, Dynamic Island, home indicator, 59/34 px insets; the mouse as a finger: an ensō cursor (pressed: smaller, filled), drag to scroll what a finger would (nearest scroller on the drag's axis, `touch-action` and the app's `preventDefault` respected, coasting, snapping rails land on a snap point, the click after a drag swallowed), mouse → touch events for the app's gestures, right-click = long-press |
| `tv-shots.mjs` | the TV app on the same world, served by the e2e fakes in Node and driven in headless Chrome, for kirill.es's four TV screenshots |
| `phone-shots.mjs` | the built demo in headless Chrome, for kirill.es's stills of the phone app |

```sh
node demo/snapshot.mjs                 # ~1 min; needs .env.local + phone/.devcreds.json
node demo/upright.mjs                  # ~30 s, after every full snapshot; needs ImageMagick
node demo/snapshot.mjs lists           # instead of both: only trending, Search's lists and news again
node demo/trailers.mjs                 # ~30 min for 42 trailers; needs yt-dlp, ffmpeg
DEMO_OUT=../kirill.es/static/vibe-reel-demo npx vite build --config demo/vite.config.js
```

`DEMO_DATA` (default `demo/data/`, git-ignored, ~330 MB) holds the snapshot, artwork and trailers.
Existing images and trailers are kept, so a re-run only fetches what is new. The build empties
`DEMO_OUT` and serves under `DEMO_BASE` (default `/vibe-reel-demo/`). kirill.es loads
`/vibe-reel-demo/index.html?frame`. Files there are cached for four hours: scripts have a hash in
their name, the service worker and the snapshot one in their address (`__DEMO_V__`), so a visitor
from yesterday gets the new build whole. Look at the pictures of a new snapshot before it goes on the
public page.

How playback works: PlaybackInfo answers a single direct-play MP4 source whose `Id` is the trailer
file's. The phone's `directUrl()` puts it in `mediaSourceId=`, and the service worker maps that
onto `media/`. A start from a page converts the resume point to the same fraction of the trailer
(`demoResume`, in boot.js `resume`). Progress reports are scaled back to the film's runtime in
`routes.js`, so Continue Watching, "1 h 6 min left" and watched-at-90 % behave as for the film.
An episode plays its series' trailer. The Trailer button plays the same file through the app's
trailer mode (`src/trailerstream.js`).

## Phone stills

```sh
DEMO_OUT=../kirill.es/static/vibe-reel-demo SHOTS_OUT=../kirill.es/static/project-previews/vibe-reel node demo/phone-shots.mjs   # ~40 s
```

`phone-demo.webp` is the poster under the live phone, so it is the demo's own first screen. The two
`web-*.webp` stand side by side in the drawn browser window (*Peaky Blinders* on Home, `SLIDE`; the trailer
of *Your Name.*, `PLAY` and `PLAY_AT`); they are shot in that pane's shape, where the title and Play fit whole.

## TV screenshots

```sh
SHOTS_OUT=../kirill.es/static/project-previews/vibe-reel node demo/tv-shots.mjs   # ~40 s
cd ../kirill.es && node scripts/bleed-shots.mjs                                   # the film strip's versions of them
```

It builds the TV app, signs it in to the fakes, walks to each screen with the remote's keys at
1920×1080 and writes 1280×720 WebPs (the PNGs stay in `$DEMO_DATA/tv-shots`). Needs
`google-chrome`, `ffmpeg`, ImageMagick, `.env.local` and `phone/.devcreds.json`: full-size
backdrops, the still and its chapters come from Jellyfin (GET only).

| Shot | What |
|---|---|
| **tv-home** | the first Continue Watching card in focus |
| **tv-detail** | *Pulp Fiction* (`DETAIL`), focus on Resume. A title from `RESUME` in `src/world.js`, or Start over is missing |
| **tv-search** | "spi" typed on the keyboard: titles in the library, titles to add, and a made-up download at 43 % |
| **tv-player** | *Chainsaw Man* (`PLAY`) with the OSD up |

The player gets the title's real media source, so the OSD shows its resolution, HDR, audio and chapters. Its video
is one frame of the real file at `PLAY_AT` (default 25:00), tone-mapped, held for the whole runtime,
so the OSD reads the film's own timeline.

Look at all four before replacing a set: only the demo account ("Kirill"), no LAN addresses, no
file paths, the artwork fit for a public page.
