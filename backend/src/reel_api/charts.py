"""Charts — the VibeReel Search overlay's browse categories.

  GET /api/charts        -> the categories, each with a few poster thumbnails
  GET /api/charts/{key}  -> one category's titles, lookup-shaped, in chart order

Every category says who publishes it (`source`, the card's kicker) and which
row of the browse page it belongs to (`group`: "top", "genre", "canon", in
that order). A category that ranks movies and shows has one list per kind,
which the clients show one at a time. Its titles come from one of five places:

  * an IMDb chart (`chartTitles`, exactly what imdb.com/chart/... shows): the
    Top 250 movies and the Top 250 shows, one category;
  * an IMDb award search: every Best Picture winner (`advancedTitleSearch`
    with an `awardConstraint`, newest first). IMDb only knows categories for
    the Oscars ("No award categories supported for this event." for the
    Emmys, Cannes, the Golden Globes — measured Dec 2026), and a chronological
    list has no rank: `rank` is None, the clients draw no #badge;
  * a Letterboxd list: Letterboxd's own Top 500 films (its first 250) and Top
    250 Miniseries (it ranks no returning series: they aren't on Letterboxd,
    Dec 2026), the Sight and Sound 2022 critics' poll and AFI's 100 Years...100
    Movies (2007) as their publishers keep them there;
  * a Metacritic list: the first 250 of its best movies and of its best TV shows
    of all time, both by Metascore, the critics' average (the shows' list has a
    good many documentaries and specials).
    These two are read off the site's pages (_Site): the list pages name the
    titles in order, each title's own page has its IMDb id, asked for once and
    kept in the state dir (`letterboxd.json`, `metacritic.json`, with the last
    good copy of each list, served when the site fails after a restart). The
    titles' data — rating, poster — is then IMDb's (`titles(ids:)`), like every
    other category;
  * `genre-<Genre>` — the TOP_N best-rated movies and shows in a genre
    (`advancedTitleSearch` sorted by rating), with a vote floor so a title
    rated 9.6 by 800 people doesn't lead the list. Movies use IMDb's own 25k
    floor for its genre charts; shows need a higher one — at 25k the lists
    fill up with fan-voted anime and web series (measured Sep 2026). Some
    genres have fewer than TOP_N titles above it, so their lists would end on
    the worst of them (1.2 "Queen Cleopatra"): MIN_RATING keeps those out.

A category's list is cached for LIST_TTL (a failed refresh serves the old
one). Its titles are resolved through Sonarr/Radarr (`imdb:` lookup) like
trending — so they carry the tvdb/tmdb id, poster and overview the client's
lookup/add flow expects — and each resolution is cached for RESOLVE_TTL, since
an IMDb id's tvdb/tmdb match doesn't change. Only `added` goes stale that way,
so it is re-derived on every request from the arr's library (ids cached
LIBRARY_TTL). A title is asked for at the arr of its list first, then at the
other one: Metacritic's best movie is Dekalog, a series to IMDb and TVDB, and
its shows include TV films, which only Radarr knows. One neither knows is left
out, as on the trending rail.
"""

import asyncio
import json
import logging
import re
import time
from itertools import zip_longest

import httpx

from . import statefile
from .arr import ArrError
from .trending import IMDB_GRAPHQL, dedupe

log = logging.getLogger("reel_api")

TOP_N = 100  # per kind: a genre is its 100 best-rated movies + its 100 best-rated shows
MIN_RATING = 6.0  # of a genre list's titles
LIST_TTL = 24 * 3600
RESOLVE_TTL = 7 * 24 * 3600
LIBRARY_TTL = 60
PREVIEW = 3  # poster thumbnails per category on the index
# The index waits this long for a category's list, then leaves it out of that
# answer (the fetch carries on and is cached): a cold Letterboxd or Metacritic
# list reads hundreds of title pages, and one slow source must not hold up every card.
INDEX_WAIT = 8
IMDB_IDS_MAX = 250  # titles(ids:) answers "Too many ids. Maximum: 250" above it

SITE_CONCURRENCY = 4  # pages in flight per site (a cold cache reads ~900 Letterboxd and 500 Metacritic ones once)

_TITLE_TYPES = {"tv": ["tvSeries", "tvMiniSeries"], "movie": ["movie"]}
_MIN_VOTES = {"movie": 25_000, "tv": 50_000}
_KIND_TITLE = {"movie": "Movies", "tv": "Shows"}

# IMDb genre ids (they double as display names). Kept to the ones with enough
# well-voted titles of both kinds to fill a list.
GENRES = [
    "Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary",
    "Drama", "Family", "Fantasy", "History", "Horror", "Music", "Mystery",
    "Romance", "Sci-Fi", "Sport", "Thriller", "War", "Western",
]

_FIELDS = """
  id
  titleText { text }
  releaseYear { year }
  ratingsSummary { aggregateRating voteCount }
  primaryImage { url }
"""

_CHART_QUERY = """
query Chart($chart: ChartTitleType!) {
  chartTitles(chart: { chartType: $chart }, first: 250) {
    edges { currentRank node { %s } }
  }
}
""" % _FIELDS

_GENRE_QUERY = """
query Genre($types: [String!]!, $genre: String!, $votes: Int!, $rating: Float!, $n: Int!) {
  advancedTitleSearch(
    first: $n
    constraints: {
      titleTypeConstraint: { anyTitleTypeIds: $types }
      genreConstraint: { allGenreIds: [$genre] }
      userRatingsConstraint: { aggregateRatingRange: { min: $rating }, ratingsCountRange: { min: $votes } }
    }
    sort: { sortBy: USER_RATING, sortOrder: DESC }
  ) {
    edges { node { title { %s } } }
  }
}
""" % _FIELDS

_AWARD_QUERY = """
query Award($types: [String!]!, $event: ID!, $category: ID!, $n: Int!) {
  advancedTitleSearch(
    first: $n
    constraints: {
      titleTypeConstraint: { anyTitleTypeIds: $types }
      awardConstraint: {
        allEventNominations: [{ eventId: $event, searchAwardCategoryId: $category, winnerFilter: WINNER_ONLY }]
      }
    }
    sort: { sortBy: YEAR, sortOrder: DESC }
  ) {
    edges { node { title { %s } } }
  }
}
""" % _FIELDS

_TITLES_QUERY = """
query Titles($ids: [ID!]!) {
  titles(ids: $ids) { %s }
}
""" % _FIELDS

# In display order. `chart`, `letterboxd` and `metacritic` name a kind's own list;
# `kind_titles` overrides _KIND_TITLE where a list holds less than its kind.
_CATEGORIES = [
    {"key": "imdb-top", "title": "Top 250", "source": "IMDb", "group": "top", "kinds": ["movie", "tv"],
     "chart": {"movie": "TOP_RATED_MOVIES", "tv": "TOP_RATED_TV_SHOWS"}},
    {"key": "letterboxd-top", "title": "Top 250", "source": "Letterboxd", "group": "top", "kinds": ["movie", "tv"],
     "letterboxd": {"movie": "official/list/letterboxds-top-500-films", "tv": "official/list/top-250-miniseries"},
     "limit": 250, "kind_titles": {"tv": "Miniseries"}},
    {"key": "metacritic-top", "title": "Top 250", "source": "Metacritic", "group": "top", "kinds": ["movie", "tv"],
     "metacritic": {"movie": "browse/movie", "tv": "browse/tv"}, "limit": 250},
] + [
    {"key": "genre-" + g, "title": g, "source": "IMDb", "group": "genre", "genre": g, "kinds": ["movie", "tv"]}
    for g in GENRES
] + [
    {"key": "sight-and-sound", "title": "Greatest Films of All Time", "source": "Sight and Sound", "group": "canon",
     "kinds": ["movie"],
     "letterboxd": {"movie": "sightsoundmag/list/sight-and-sounds-greatest-films-of-all-time"}},
    {"key": "afi-100", "title": "100 Greatest American Films", "source": "AFI", "group": "canon", "kinds": ["movie"],
     "letterboxd": {"movie": "afi/list/afis-100-years100-movies-10th-anniversary"}},
    {"key": "oscars-best-picture", "title": "Best Picture Winners", "source": "Oscars", "group": "canon",
     "kinds": ["movie"], "award": {"event": "ev0000003", "category": "bestPicture"}},
]


class ChartsError(Exception):
    """A source unreachable or answering with an error, and nothing cached."""


class NoSuchChart(Exception):
    pass


def _thumb(url: str | None, width: int = 200) -> str | None:
    """Amazon's image CDN resizes on request: `…@._V1_.jpg` is the ~2000px
    original, `…@._V1_QL75_UX200_.jpg` a 200px-wide JPEG of ~10 KB — cards draw them
    at most ~170px wide, and every oversized decode costs the TV GPU memory."""
    if not url or "._V1_" not in url:
        return url
    return url.split("._V1_")[0] + f"._V1_QL75_UX{width}_.jpg"


def _hit(t: dict, rank: int | None) -> dict:
    rs = t.get("ratingsSummary") or {}
    return {
        "imdb_id": t["id"],
        "title": (t.get("titleText") or {}).get("text") or "",
        "rating": rs.get("aggregateRating"),
        "rating_votes": rs.get("voteCount") or 0,
        "rank": rank,
        "image": (t.get("primaryImage") or {}).get("url"),
    }


def categories() -> list[dict]:
    """Every category in display order: key, title, source, group, the kinds
    its titles come in, and where its list comes from."""
    return [dict(c) for c in _CATEGORIES]


_BY_KEY = {c["key"]: c for c in categories()}


class _Site:
    """A website whose ranked lists are read off its pages: a list's pages name
    its titles in order, by the site's own slugs, and each title's own page has
    its IMDb id. Both are kept in the state dir, `{"films": {slug: imdb id},
    "lists": {path: [slug, …]}}`: a title's page is read once, and a list the
    site refuses is served from its last good copy, also after a restart.

    A site says where its pages are (`list_url`, `title_url`) and what they look
    like (markup of Dec 2026): `item` opens each title on a list page, `slug` is
    searched from there, and `pages` reads how many pages the list has off its
    first one."""

    name: str  # as log lines and errors say it
    url: str
    state: str  # its file in the state dir
    headers: dict[str, str] = {}
    item: str
    slug: re.Pattern[str]  # group 1: the slug
    imdb: re.Pattern[str]  # group 1: the IMDb id on a title's page

    def __init__(self):
        self.client = httpx.AsyncClient(timeout=20, headers=self.headers)
        self._sem = asyncio.Semaphore(SITE_CONCURRENCY)
        self._saved: dict | None = None  # the state file, read on first use

    def _state(self) -> dict:
        if self._saved is None:
            self._saved = {"films": {}, "lists": {}}
            try:
                saved = json.loads((statefile.state_dir() / self.state).read_text())
                self._saved["films"].update(saved.get("films") or {})
                self._saved["lists"].update(saved.get("lists") or {})
            except FileNotFoundError:
                pass
            except (OSError, ValueError, AttributeError) as e:
                log.warning("charts: %s unreadable, starting empty: %s", self.state, e)
        return self._saved

    def _save(self) -> None:
        try:
            statefile.write_json_atomic(statefile.state_dir() / self.state, self._state())
        except OSError as e:
            log.warning("charts: could not save %s: %s", self.state, e)

    async def get(self, url: str) -> str:
        try:
            r = await self.client.get(url)
        except httpx.HTTPError as e:
            raise ChartsError(f"{self.name} unreachable: {e}") from e
        if r.status_code != 200:
            raise ChartsError(f"{self.name} HTTP {r.status_code}")
        return r.text

    def slugs(self, page: str) -> list[str]:
        """One list page's titles, in order."""
        return [m.group(1) for card in page.split(self.item)[1:] if (m := self.slug.search(card))]

    async def _list(self, path: str, limit: int | None) -> list[str]:
        """The list's slugs in order (its first `limit`)."""
        first = await self.get(self.list_url(path, 1))
        slugs = self.slugs(first)
        if not slugs:
            raise ChartsError(f"{self.name} list page without titles (markup changed?)")
        last = self.pages(path, first)
        if limit is not None:
            last = min(last, -(-limit // len(slugs)))
        for page in await asyncio.gather(*(self.get(self.list_url(path, n)) for n in range(2, last + 1))):
            slugs += self.slugs(page)
        return slugs[:limit]

    async def _imdb_ids(self, slugs: list[str]) -> dict[str, str]:
        """slug -> IMDb id. Known slugs are never fetched again; a page that
        fails (or has no IMDb id) leaves its title out until the next refresh."""
        films = self._state()["films"]
        todo = [s for s in dict.fromkeys(slugs) if s not in films]

        async def one(slug: str) -> None:
            async with self._sem:
                try:
                    page = await self.get(self.title_url(slug))
                except ChartsError as e:
                    log.warning("charts: %s title %s: %s", self.name, slug, e)
                    return
            m = self.imdb.search(page)
            if m:
                films[slug] = m.group(1)
            else:
                log.warning("charts: %s title %s has no IMDb id", self.name, slug)

        await asyncio.gather(*(one(s) for s in todo))
        if todo:
            self._save()
        return films

    async def ranked(self, path: str, limit: int | None) -> list[tuple[int, str]]:
        """The list as (position, IMDb id), a gap where a title has no id."""
        lists = self._state()["lists"]
        try:
            slugs = await self._list(path, limit)
        except ChartsError as e:
            if not lists.get(path):
                raise
            log.warning("charts: %s %s failed, serving the saved copy: %s", self.name, path, e)
            slugs = lists[path]
        else:
            if lists.get(path) != slugs:
                lists[path] = slugs
                self._save()
        films = await self._imdb_ids(slugs)
        return [(rank, films[s]) for rank, s in enumerate(slugs, 1) if s in films]


class _Letterboxd(_Site):
    """Lists by 100 films; a film page links its IMDb page ("More at IMDb")."""

    name = "letterboxd"
    url = "https://letterboxd.com"
    state = "letterboxd.json"
    imdb = re.compile(r"imdb\.com/title/(tt\d+)")
    item = '<li class="posteritem'
    slug = re.compile(r'data-item-slug="([^"]+)"')

    def list_url(self, path, page):
        return f"{self.url}/{path}/" + (f"page/{page}/" if page > 1 else "")

    def title_url(self, slug):
        return f"{self.url}/film/{slug}/"

    def pages(self, path, first):
        return max((int(n) for n in re.findall(rf'href="/{re.escape(path)}/page/(\d+)/"', first)), default=1)


class _Metacritic(_Site):
    """Lists by 50 titles, their slug "movie/<name>" or "tv/<name>". A title's
    page has its IMDb id as a string of its own in the page's data (only a
    show's also links the IMDb page; other films' ids there are parts of picture
    names). httpx's own User-Agent gets a 403."""

    name = "metacritic"
    url = "https://www.metacritic.com"
    state = "metacritic.json"
    headers = {"User-Agent": "reel-api (VibeReel)"}
    imdb = re.compile(r'"(tt\d{7,})"')
    # a card is one link, behind an "In Theaters" ribbon on a film in cinemas now
    item = 'data-testid="filter-results"'
    slug = re.compile(r'<a\b[^>]*href="/((?:movie|tv)/[^"/]+)/"')
    _page = re.compile(r"<span[^>]*>(\d+)</span>")

    def list_url(self, path, page):
        return f"{self.url}/{path}/" + (f"?page={page}" if page > 1 else "")

    def title_url(self, slug):
        return f"{self.url}/{slug}/"

    def pages(self, path, first):
        nav = first.partition('data-testid="navigation-pagination"')[2].partition("</nav>")[0]
        return max((int(n) for n in self._page.findall(nav)), default=1)


class Charts:
    def __init__(self, arr_clients: dict):
        self.arr = arr_clients
        self._client = httpx.AsyncClient(
            timeout=20, headers={"x-imdb-client-name": "imdb-web-next"}
        )
        self._imdb_sem = asyncio.Semaphore(6)
        self.sites: dict[str, _Site] = {s.name: s for s in (_Letterboxd(), _Metacritic())}
        # (key, kind) -> (fetched_at, hits); a failed refresh keeps the old list
        self._lists: dict[tuple[str, str], tuple[float, list[dict]]] = {}
        self._list_locks: dict[tuple[str, str], asyncio.Lock] = {}
        # (kind, imdb_id) -> (resolved_at, lookup-shaped dict | None)
        self._resolved: dict[tuple[str, str], tuple[float, dict | None]] = {}
        # kind -> (fetched_at, set of tvdb/tmdb ids in the library)
        self._library: dict[str, tuple[float, set[str]]] = {}

    # ---- IMDb --------------------------------------------------------------

    async def _gql(self, query: str, variables: dict) -> dict:
        async with self._imdb_sem:
            try:
                r = await self._client.post(IMDB_GRAPHQL, json={"query": query, "variables": variables})
            except httpx.HTTPError as e:
                raise ChartsError(f"imdb unreachable: {e}") from e
        if r.status_code != 200:
            raise ChartsError(f"imdb HTTP {r.status_code}")
        try:
            body = r.json()
        except ValueError as e:  # a captive portal / edge error page on a 200
            raise ChartsError(f"imdb answered non-JSON: {e}") from e
        if body.get("errors") or not body.get("data"):
            raise ChartsError(f"imdb: {str(body.get('errors'))[:200]}")
        return body["data"]

    async def _titles(self, ids: list[str]) -> dict[str, dict]:
        """IMDb's data for these ids (an unknown id comes back with null
        fields), IMDB_IDS_MAX per request."""
        out = {}
        for i in range(0, len(ids), IMDB_IDS_MAX):
            data = await self._gql(_TITLES_QUERY, {"ids": ids[i:i + IMDB_IDS_MAX]})
            for t in data.get("titles") or []:
                if t and t.get("id"):
                    out[t["id"]] = t
        return out

    async def _fetch(self, cat: dict, kind: str) -> list[dict]:
        if "chart" in cat:
            data = await self._gql(_CHART_QUERY, {"chart": cat["chart"][kind]})
            return [_hit(e["node"], e["currentRank"]) for e in data["chartTitles"]["edges"]]
        if "award" in cat:
            data = await self._gql(_AWARD_QUERY, {
                "types": _TITLE_TYPES[kind], **cat["award"], "n": 250,
            })
            return [_hit(e["node"]["title"], None) for e in data["advancedTitleSearch"]["edges"]]
        for name, site in self.sites.items():
            if name in cat:
                ranked = await site.ranked(cat[name][kind], cat.get("limit"))
                data = await self._titles(list(dict.fromkeys(i for _, i in ranked)))
                return [_hit(data.get(i) or {"id": i}, rank) for rank, i in ranked]
        data = await self._gql(_GENRE_QUERY, {
            "types": _TITLE_TYPES[kind],
            "genre": cat["genre"],
            "votes": _MIN_VOTES[kind],
            "rating": MIN_RATING,
            "n": TOP_N,
        })
        edges = data["advancedTitleSearch"]["edges"]
        return [_hit(e["node"]["title"], i + 1) for i, e in enumerate(edges)]

    async def _list(self, cat: dict, kind: str, ttl: float = LIST_TTL) -> list[dict]:
        k = (cat["key"], kind)
        async with self._list_locks.setdefault(k, asyncio.Lock()):
            cached = self._lists.get(k)
            if cached and time.monotonic() - cached[0] < ttl:
                return cached[1]
            try:
                hits = await self._fetch(cat, kind)
            except ChartsError as e:
                if cached:
                    log.warning("charts %s/%s refresh failed, serving stale: %s", *k, e)
                    return cached[1]
                raise
            self._lists[k] = (time.monotonic(), hits)
            return hits

    # ---- Sonarr/Radarr -------------------------------------------------------

    async def _library_ids(self, kind: str) -> set[str]:
        cached = self._library.get(kind)
        if cached and time.monotonic() - cached[0] < LIBRARY_TTL:
            return cached[1]
        ids = await self.arr[kind].library_ids()
        self._library[kind] = (time.monotonic(), ids)
        return ids

    async def _resolve(self, kind: str, hits: list[dict], ttl: float = RESOLVE_TTL,
                       concurrency: int = 8) -> list[dict]:
        """The hits as the arrs' lookup results: `kind`'s arr, else the other one
        (whose `type` the result then has)."""
        kinds = sorted(self.arr, key=lambda k: k != kind)
        sem = asyncio.Semaphore(concurrency)
        now = time.monotonic()

        async def one(hit):
            for k in kinds:
                cached = self._resolved.get((k, hit["imdb_id"]))
                if cached and now - cached[0] < ttl:
                    found = cached[1]
                else:
                    async with sem:
                        try:
                            found = await self.arr[k].by_imdb(hit["imdb_id"])
                        except Exception as e:  # one bad lookup costs one tile, not the list
                            log.warning("charts: %s lookup %s failed: %s", k, hit["imdb_id"], e)
                            return None  # not cached: retried on the next request
                    self._resolved[(k, hit["imdb_id"])] = (time.monotonic(), found)
                if found:
                    out = {**found, **{f: hit[f] for f in ("imdb_id", "rating", "rating_votes", "rank")}}
                    out.pop("digital_release", None)
                    return out
            return None

        resolved = await asyncio.gather(*(one(h) for h in hits))
        return dedupe(r for r in resolved if r)

    # ---- endpoints -----------------------------------------------------------

    def _kinds(self, cat: dict) -> list[str]:
        return [k for k in cat["kinds"] if k in self.arr]

    async def _list_within(self, cat: dict, kind: str, ttl: float, wait: float) -> list[dict]:
        """_list, but give up waiting after `wait` s — the fetch itself carries
        on (shielded) and fills the cache for the next request."""
        task = asyncio.ensure_future(self._list(cat, kind, ttl))
        task.add_done_callback(lambda t: t.cancelled() or t.exception())  # retrieved: no "never retrieved"
        return await asyncio.wait_for(asyncio.shield(task), wait)

    async def index(self, ttl: float = LIST_TTL, wait: float = INDEX_WAIT) -> list[dict]:
        """Every category with PREVIEW poster thumbnails (IMDb's, so the index
        costs no arr lookups). A category whose lists all failed, or are still
        loading after `wait` s, is left out rather than failing (or holding up)
        the whole index."""

        async def one(cat):
            kinds = self._kinds(cat)
            if not kinds:
                return None
            lists = await asyncio.gather(*(self._list_within(cat, k, ttl, wait) for k in kinds),
                                         return_exceptions=True)
            ok = [l for l in lists if not isinstance(l, BaseException)]
            if not ok:
                err = lists[0]
                why = "still loading" if isinstance(err, asyncio.TimeoutError) else err
                log.warning("charts: %s unavailable: %s", cat["key"], why)
                return None
            # Interleave the kinds so a preview shows a movie and a show.
            posters = [
                _thumb(h["image"])
                for row in zip_longest(*(l[:PREVIEW] for l in ok))
                for h in row
                if h and h.get("image")
            ][:PREVIEW]
            return {
                "key": cat["key"],
                "title": cat["title"],
                "source": cat["source"],
                "group": cat["group"],
                "types": kinds,
                "count": sum(len(l) for l in ok),
                "posters": posters,
            }

        out = [c for c in await asyncio.gather(*(one(c) for c in categories())) if c]
        if not out:
            raise ChartsError("no chart could be fetched")
        return out

    async def warm(self, margin: float = 0, pause: float = 0.5) -> None:
        """Pre-build every category, so nobody opening one waits for its list
        and ~40-500 arr lookups (a cold genre took ~5 s, measured).

        Run at startup and then periodically (app.py): `margin` makes the
        refresh happen *before* expiry — anything that would go stale within
        `margin` seconds is refetched now, so a request never lands on an
        expired entry. Deliberately gentle on IMDb, the list sites and the arrs:
        one category at a time, two lookups in flight, a pause in between.
        Failures are only logged — the request path still fetches on demand."""
        list_ttl = max(LIST_TTL - margin, 0)
        resolve_ttl = max(RESOLVE_TTL - margin, 0)
        try:
            await self.index(list_ttl)
        except Exception as e:
            log.warning("charts: warm-up of the index failed: %s", e)
        for cat in categories():
            for kind in self._kinds(cat):
                try:
                    hits = await self._list(cat, kind, list_ttl)
                    await self._resolve(kind, hits, resolve_ttl, concurrency=2)
                except Exception as e:
                    log.warning("charts: warm-up of %s/%s failed: %s", cat["key"], kind, e)
                await asyncio.sleep(pause)

    async def get(self, key: str) -> dict:
        """One category, a section per kind. A kind whose list is unavailable is
        left out while another one answers; its arr failing fails the whole, the
        other arr failing costs a section only the titles it has from there."""
        cat = _BY_KEY.get(key)
        if not cat or not self._kinds(cat):
            raise NoSuchChart(key)
        titles = {**_KIND_TITLE, **cat.get("kind_titles", {})}

        async def section(kind):
            hits, library = await asyncio.gather(self._list(cat, kind), self._library_ids(kind))
            results = await self._resolve(kind, hits)
            libraries = {kind: library}
            for other in {r["type"] for r in results} - {kind}:
                try:
                    libraries[other] = await self._library_ids(other)
                except ArrError as e:
                    log.warning("charts: %s/%s without its %s titles: %s", key, kind, other, e)
            results = [r for r in results if r["type"] in libraries]
            for r in results:
                r["added"] = r["id"] in libraries[r["type"]]
            return {"type": kind, "title": titles[kind], "results": results}

        kinds = self._kinds(cat)
        answers = await asyncio.gather(*(section(k) for k in kinds), return_exceptions=True)
        sections = [a for a in answers if not isinstance(a, BaseException)]
        for kind, a in zip(kinds, answers):
            if isinstance(a, BaseException):
                if not sections or not isinstance(a, ChartsError):
                    raise a
                log.warning("charts: %s/%s unavailable, left out: %s", key, kind, a)
        return {"key": key, "title": cat["title"], "source": cat["source"], "group": cat["group"],
                "sections": sections}
