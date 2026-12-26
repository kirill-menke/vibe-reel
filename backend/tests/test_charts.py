"""GET /api/charts and /api/charts/{key} (charts.py): IMDb chartTitles /
advancedTitleSearch / titles(ids:), Letterboxd's and Metacritic's lists ->
Sonarr/Radarr `imdb:` resolution -> dedupe, with `added` re-derived from the arr
library on every request.

IMDb is ImdbSim (tests/support/imdb.py): the genre query's own variables
(types, genre, vote floor, n) decide what it answers, so a wrong variable
shows up as a wrong result. The other two are LetterboxdSim and MetacriticSim
(tests/support/), empty unless a test adds a list: their categories then fail
like an unreachable source (test_charts_letterboxd.py and
test_charts_metacritic.py cover them). Caches run on a FakeClock installed on
charts.py.
"""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from reel_api import charts as charts_mod
from reel_api.models import Chart, ChartIndex
from tests.support.arr import movie_obj, series_obj
from tests.support.imdb import IMG, ImdbSim, ImdbTitle
from tests.support.letterboxd import LbFilm, LetterboxdSim
from tests.support.metacritic import McTitle, MetacriticSim

CATS = charts_mod.categories()
# (category, kind) lists — also the IMDb requests of a full index: one each, a
# Letterboxd or Metacritic list's being its titles(ids:) call
PAIRS = sum(len(c["kinds"]) for c in CATS)
SITE_LISTS = {(site, c["key"], k): path for site in ("letterboxd", "metacritic")
              for c in CATS for k, path in c.get(site, {}).items()}
IMDB_PAIRS = PAIRS - len(SITE_LISTS)  # … the IMDb requests when both sites' lists fail


@pytest.fixture
def imdb(upstream):
    return ImdbSim(upstream)


@pytest.fixture(autouse=True)
def letterboxd(upstream):
    return LetterboxdSim(upstream)


@pytest.fixture(autouse=True)
def metacritic(upstream):
    return MetacriticSim(upstream)


@pytest.fixture(autouse=True)
def arrs(sonarr, radarr):
    """Most lists hold movies and shows, so a chart asks both."""


def movie(imdb, radarr, n, *, rating=8.0, votes=100_000, genres=("Drama",), resolve=True, library=False,
          tmdb=None, image="default", year=None, awards=(), **kw):
    tid = f"tt{9_300_000 + n}"
    imdb.add(ImdbTitle(tid, f"Film {n}", "movie", rating=rating, votes=votes, genres=list(genres), image=image,
                       year=year, awards=list(awards)))
    if resolve:
        obj = movie_obj(tmdb or 6000 + n, f"Film {n}", imdb=tid, **kw)
        radarr.add_movie(obj) if library else radarr.add_catalog(obj)
    return tid


def show(imdb, sonarr, n, *, rating=8.5, votes=100_000, genres=("Drama",), kind="tvSeries", resolve=True,
         library=False, image="default"):
    tid = f"tt{9_400_000 + n}"
    imdb.add(ImdbTitle(tid, f"Series {n}", kind, rating=rating, votes=votes, genres=list(genres), image=image))
    if resolve:
        obj = series_obj(8000 + n, f"Series {n}", imdb=tid)
        sonarr.add_series(obj) if library else sonarr.add_catalog(obj)
    return tid


def thumb(tid):
    return IMG.format(id=tid).split("._V1_")[0] + "._V1_QL75_UX200_.jpg"


async def get_chart(api, key, status=200):
    r = await api.get(f"/api/charts/{key}")
    assert r.status_code == status, r.text
    if status == 200:
        Chart.model_validate(r.json())
        return r.json()
    return r


async def get_index(api, status=200):
    r = await api.get("/api/charts")
    assert r.status_code == status, r.text
    if status == 200:
        ChartIndex.model_validate(r.json())
        return {c["key"]: c for c in r.json()["categories"]}
    return r


def fail_when(imdb, pred, status=500):
    """Make ImdbSim answer `status` for every request whose variables match pred."""
    real = imdb._handle

    def handle(request):
        v = json.loads(request.content).get("variables") or {}
        if pred(v):
            imdb.requests.append((v, request.headers))
            return httpx.Response(status, text="error")
        return real(request)

    imdb.route.side_effect = handle


# ---------------------------------------------------------------- categories


def test_categories_keys_groups_and_sources():
    # one card per ranker, then the genres, then the critics: the display order
    assert [c["key"] for c in CATS] == ["imdb-top", "letterboxd-top", "metacritic-top",
                                        *("genre-" + g for g in charts_mod.GENRES),
                                        "sight-and-sound", "afi-100", "oscars-best-picture"]
    by = {c["key"]: c for c in CATS}
    assert {c["key"]: c["group"] for c in CATS if c["group"] != "genre"} == {
        "imdb-top": "top", "letterboxd-top": "top", "metacritic-top": "top",
        "sight-and-sound": "canon", "afi-100": "canon", "oscars-best-picture": "canon"}
    assert by["imdb-top"] == {"key": "imdb-top", "title": "Top 250", "source": "IMDb", "group": "top",
                              "kinds": ["movie", "tv"],
                              "chart": {"movie": "TOP_RATED_MOVIES", "tv": "TOP_RATED_TV_SHOWS"}}
    assert by["letterboxd-top"] == {"key": "letterboxd-top", "title": "Top 250", "source": "Letterboxd",
                                    "group": "top", "kinds": ["movie", "tv"],
                                    "letterboxd": {"movie": "official/list/letterboxds-top-500-films",
                                                   "tv": "official/list/top-250-miniseries"},
                                    "limit": 250, "kind_titles": {"tv": "Miniseries"}}
    assert by["metacritic-top"] == {"key": "metacritic-top", "title": "Top 250", "source": "Metacritic",
                                    "group": "top", "kinds": ["movie", "tv"],
                                    "metacritic": {"movie": "browse/movie", "tv": "browse/tv"}, "limit": 250}
    assert {k: by[k]["source"] for k in ("sight-and-sound", "afi-100", "oscars-best-picture")} == {
        "sight-and-sound": "Sight and Sound", "afi-100": "AFI", "oscars-best-picture": "Oscars"}
    assert by["oscars-best-picture"]["award"] == {"event": "ev0000003", "category": "bestPicture"}
    assert by["genre-Sci-Fi"] == {"key": "genre-Sci-Fi", "title": "Sci-Fi", "source": "IMDb", "group": "genre",
                                  "genre": "Sci-Fi", "kinds": ["movie", "tv"]}
    # the critics' lists are films only
    assert all(c["kinds"] == ["movie"] for c in CATS if c["group"] == "canon")


@pytest.mark.parametrize("url,want", [
    (None, None),
    ("", ""),
    ("https://img.test/x.jpg", "https://img.test/x.jpg"),
    ("https://m.media-amazon.test/images/M/abc@._V1_.jpg",
     "https://m.media-amazon.test/images/M/abc@._V1_QL75_UX200_.jpg"),
    ("https://m.media-amazon.test/images/M/abc@._V1_QL50_UY400_.jpg",
     "https://m.media-amazon.test/images/M/abc@._V1_QL75_UX200_.jpg"),
])
def test_thumb_rewrite(url, want):
    assert charts_mod._thumb(url) == want


def test_thumb_width():
    assert charts_mod._thumb("https://i.test/a@._V1_.jpg", 120) == "https://i.test/a@._V1_QL75_UX120_.jpg"


# ---------------------------------------------------------------- index


async def test_index_lists_every_category_with_preview_posters(api, imdb, sonarr, radarr, letterboxd, metacritic):
    films = [movie(imdb, radarr, n, rating=9 - n / 10, genres=("Crime",)) for n in range(1, 6)]
    shows = [show(imdb, sonarr, n, rating=9 - n / 10, genres=("Crime",)) for n in range(1, 3)]
    imdb.set_chart("TOP_RATED_MOVIES", films)
    imdb.set_chart("TOP_RATED_TV_SHOWS", shows)
    read = {}
    for i, ((site, key, kind), path) in enumerate(SITE_LISTS.items()):
        tid = movie(imdb, radarr, 10 + i) if kind == "movie" else show(imdb, sonarr, 10 + i)
        if site == "letterboxd":
            letterboxd.add_list(path, [LbFilm(f"{key}-{kind}", "X", imdb=tid)])
        else:
            metacritic.add_list(path, [McTitle(f"{kind}/x", "X", imdb=tid)])
        read.setdefault(key, []).append(tid)
    oscar = movie(imdb, radarr, 20, year=1999, awards=[("ev0000003", "bestPicture", True)])
    idx = await get_index(api)
    # every category, in display order, with its source and group
    assert list(idx) == [c["key"] for c in CATS]
    assert all((idx[c["key"]]["source"], idx[c["key"]]["group"]) == (c["source"], c["group"]) for c in CATS)
    # both kinds of a Top 250 count, and its preview interleaves them: movie, show, movie
    assert idx["imdb-top"] == {"key": "imdb-top", "title": "Top 250", "source": "IMDb", "group": "top",
                               "types": ["movie", "tv"], "count": 7,
                               "posters": [thumb(films[0]), thumb(shows[0]), thumb(films[1])]}
    # the posters of a list read off a site are IMDb's, like every other card's
    assert all(idx[k]["count"] == len(t) and idx[k]["posters"] == [thumb(x) for x in t] for k, t in read.items())
    assert idx["oscars-best-picture"]["posters"] == [thumb(oscar)]
    crime = idx["genre-Crime"]
    assert crime["types"] == ["movie", "tv"] and crime["count"] == 7
    assert crime["posters"] == [thumb(films[0]), thumb(shows[0]), thumb(films[1])]
    # an empty list is still listed (count 0, no posters)
    assert idx["genre-Western"]["count"] == 0 and idx["genre-Western"]["posters"] == []
    # the index costs no arr lookups at all
    assert radarr.count("/api/v3/movie/lookup") == 0 and sonarr.count("/api/v3/series/lookup") == 0
    # one IMDb call per (category, kind)
    assert len(imdb.requests) == PAIRS


async def test_index_skips_titles_without_an_image(api, imdb, radarr, sonarr):
    a = movie(imdb, radarr, 1, image=None)
    b = movie(imdb, radarr, 2)
    imdb.set_chart("TOP_RATED_MOVIES", [a, b])
    idx = await get_index(api)
    assert idx["imdb-top"]["posters"] == [thumb(b)]


async def test_index_leaves_out_a_failing_category(api, imdb, sonarr, radarr, caplog):
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    fail_when(imdb, lambda v: v.get("category") == "bestPicture" or v.get("genre") == "War")
    idx = await get_index(api)
    assert "oscars-best-picture" not in idx and "genre-War" not in idx and "imdb-top" in idx
    # a genre with one kind failing still shows the other
    fail_when(imdb, lambda v: v.get("genre") == "Horror" and v["types"] == ["movie"])
    api.app_module.charts._lists.clear()
    idx = await get_index(api)
    assert idx["genre-Horror"]["types"] == ["movie", "tv"]  # types are the configured kinds
    assert "charts: oscars-best-picture unavailable" in caplog.text


async def test_index_with_imdb_down_and_nothing_cached_is_503(api, imdb, sonarr, radarr, caplog):
    imdb.fail(exc=httpx.ConnectError("down"), times=200)
    r = await get_index(api, status=503)
    assert r.headers["Retry-After"] == "300"
    assert r.json() == {"error": "temporarily_unavailable", "detail": "charts temporarily unavailable, retry later"}
    assert "no chart could be fetched" in caplog.text


async def test_index_without_radarr_has_only_tv(make_api, imdb, sonarr):
    imdb.set_chart("TOP_RATED_TV_SHOWS", [show(imdb, sonarr, 1)])
    async with make_api(RADARR_URL=None, RADARR_API_KEY=None) as api:
        idx = await get_index(api)
        assert "imdb-top" in idx and "oscars-best-picture" not in idx
        assert all(c["types"] == ["tv"] for c in idx.values())
        assert all(v.get("types") != ["movie"] for v, _ in imdb.requests if "types" in v)
        assert [s["type"] for s in (await get_chart(api, "imdb-top"))["sections"]] == ["tv"]
        await get_chart(api, "oscars-best-picture", status=404)


async def test_index_does_not_wait_for_a_slow_list(api, imdb, radarr, caplog, monkeypatch):
    """A list still loading after `wait` (a cold Letterboxd list resolves
    hundreds of film pages) is left out of that answer instead of holding up
    every card; its fetch carries on and the next index has it."""
    a = movie(imdb, radarr, 1)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    ch = api.app_module.charts
    gate = asyncio.Event()
    real = ch._fetch

    async def slow(cat, kind):
        if cat["key"] == "afi-100":
            await gate.wait()
            return [charts_mod._hit({"id": a}, 1)]
        return await real(cat, kind)

    monkeypatch.setattr(ch, "_fetch", slow)
    # 1.5 s, not a hair: the other lists come from in-process fakes but share
    # the loop with ~30 others, and 0.05 s let all of them miss it on a busy box
    idx = {c["key"]: c for c in await ch.index(wait=1.5)}
    assert "afi-100" not in idx and "imdb-top" in idx
    assert "charts: afi-100 unavailable: still loading" in caplog.text
    gate.set()
    for _ in range(20):
        await asyncio.sleep(0)
    idx = {c["key"]: c for c in await ch.index(wait=1.5)}  # a finished fetch answers at once
    assert idx["afi-100"]["count"] == 1


# ---------------------------------------------------------------- one chart


async def test_top_chart_is_lookup_shaped_in_chart_order(api, imdb, radarr, sonarr):
    ids = [movie(imdb, radarr, n, rating=9.0 - n / 10, votes=1_000_000 - n) for n in range(1, 4)]
    unresolvable = movie(imdb, radarr, 9, resolve=False)
    imdb.set_chart("TOP_RATED_MOVIES", [ids[1], unresolvable, ids[0], ids[2]])
    imdb.set_chart("TOP_RATED_TV_SHOWS", [show(imdb, sonarr, n) for n in (2, 1)])
    body = await get_chart(api, "imdb-top")
    assert body["key"] == "imdb-top" and body["title"] == "Top 250"
    # one list per kind, each ranked on its own
    assert [(s["type"], s["title"]) for s in body["sections"]] == [("movie", "Movies"), ("tv", "Shows")]
    assert [(r["id"], r["rank"]) for r in body["sections"][1]["results"]] == [("8002", 1), ("8001", 2)]
    res = body["sections"][0]["results"]
    # the arr can't resolve tt…09: left out; the others keep IMDb's rank
    assert [(r["imdb_id"], r["rank"]) for r in res] == [(ids[1], 1), (ids[0], 3), (ids[2], 4)]
    r = res[0]
    assert r["rating"] == 8.8 and r["rating_votes"] == 1_000_000 - 2
    assert r["id"] == "6002" and r["type"] == "movie" and r["title"] == "Film 2" and r["added"] is False
    assert "digital_release" not in r
    assert [v for v, _ in imdb.requests] == [{"chart": "TOP_RATED_MOVIES"}, {"chart": "TOP_RATED_TV_SHOWS"}]
    assert {c.params["term"] for c in radarr.called("/api/v3/movie/lookup")} == {
        "imdb:" + t for t in (*ids, unresolvable)}


@pytest.mark.parametrize("down,left", [("TOP_RATED_TV_SHOWS", "movie"), ("TOP_RATED_MOVIES", "tv")])
async def test_a_kind_whose_list_is_down_is_left_out_of_the_chart(api, imdb, radarr, sonarr, caplog, down, left):
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    imdb.set_chart("TOP_RATED_TV_SHOWS", [show(imdb, sonarr, 1)])
    fail_when(imdb, lambda v: v.get("chart") == down)
    [sec] = (await get_chart(api, "imdb-top"))["sections"]
    assert sec["type"] == left and len(sec["results"]) == 1
    assert f"charts: imdb-top/{'tv' if left == 'movie' else 'movie'} unavailable, left out: imdb HTTP 500" in caplog.text
    # not remembered: the list is asked for again, and is back once IMDb answers
    imdb.route.side_effect = imdb._handle
    assert [s["type"] for s in (await get_chart(api, "imdb-top"))["sections"]] == ["movie", "tv"]


async def test_an_arr_that_is_down_is_never_taken_for_a_missing_list(api, imdb, radarr, sonarr):
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    imdb.set_chart("TOP_RATED_TV_SHOWS", [show(imdb, sonarr, 1)])
    sonarr.fail("/api/v3/series", status=500)
    r = await get_chart(api, "imdb-top", status=503)
    assert r.headers["Retry-After"] == "30"


async def test_genre_query_vote_floors_and_order(api, imdb, sonarr, radarr):
    # movies: 25k floor; shows: 50k floor
    m_ok = movie(imdb, radarr, 1, rating=8.0, votes=25_000, genres=("Sci-Fi",))
    m_low = movie(imdb, radarr, 2, rating=9.9, votes=24_999, genres=("Sci-Fi",))
    m_best = movie(imdb, radarr, 3, rating=8.5, votes=900_000, genres=("Sci-Fi", "Drama"))
    movie(imdb, radarr, 4, rating=9.5, genres=("Drama",))  # other genre
    s_ok = show(imdb, sonarr, 1, rating=9.0, votes=50_000, genres=("Sci-Fi",), kind="tvMiniSeries")
    show(imdb, sonarr, 2, rating=9.8, votes=49_999, genres=("Sci-Fi",))
    show(imdb, sonarr, 3, rating=5.9, votes=90_000, genres=("Sci-Fi",))  # enough votes, but no top list's title
    body = await get_chart(api, "genre-Sci-Fi")
    assert body["title"] == "Sci-Fi"
    secs = {s["type"]: s for s in body["sections"]}
    assert [s["type"] for s in body["sections"]] == ["movie", "tv"]
    assert [(r["imdb_id"], r["rank"]) for r in secs["movie"]["results"]] == [(m_best, 1), (m_ok, 2)]
    assert [r["imdb_id"] for r in secs["tv"]["results"]] == [s_ok]
    assert m_low not in {r["imdb_id"] for r in secs["movie"]["results"]}
    sent = sorted((v for v, _ in imdb.requests), key=lambda v: v["types"][0])
    assert sent == [
        {"types": ["movie"], "genre": "Sci-Fi", "votes": 25_000, "rating": 6.0, "n": 100},
        {"types": ["tvSeries", "tvMiniSeries"], "genre": "Sci-Fi", "votes": 50_000, "rating": 6.0, "n": 100},
    ]


async def test_genre_takes_top_n(api, imdb, radarr, sonarr):
    for n in range(1, charts_mod.TOP_N + 6):
        movie(imdb, radarr, n, rating=9.5 - n / 100, genres=("War",))
    body = await get_chart(api, "genre-War")
    res = body["sections"][0]["results"]
    assert len(res) == charts_mod.TOP_N
    assert [r["rank"] for r in res] == list(range(1, charts_mod.TOP_N + 1))


async def test_ids_resolving_to_one_title_are_deduped(api, imdb, radarr):
    a = movie(imdb, radarr, 1, tmdb=777)
    b = movie(imdb, radarr, 2, resolve=False)
    radarr.set_lookup("imdb:" + b, [movie_obj(777, "Film 1", imdb=b)])
    imdb.set_chart("TOP_RATED_MOVIES", [b, a])
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert [(r["imdb_id"], r["rank"]) for r in res] == [(b, 1)]


@pytest.mark.parametrize("key", ["nope", "genre-Nope", "genre-", "top-anime", "Top-movie", "genre-drama"])
async def test_unknown_key_is_404(api, key):
    r = await get_chart(api, key, status=404)
    assert r.json() == {"error": "no_such_chart", "detail": f"no chart {key}"}


async def test_a_failed_lookup_costs_one_tile_and_is_retried(api, imdb, radarr, caplog):
    a, b = movie(imdb, radarr, 1), movie(imdb, radarr, 2)
    imdb.set_chart("TOP_RATED_MOVIES", [a, b])
    radarr.set_lookup("imdb:" + a, httpx.Response(500))
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert [r["imdb_id"] for r in res] == [b]
    assert f"lookup {a} failed" in caplog.text
    del radarr.lookup_overrides["imdb:" + a]
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert [r["imdb_id"] for r in res] == [a, b]
    # b's resolution was cached, a's failure was not
    terms = [c.params["term"] for c in radarr.called("/api/v3/movie/lookup")]
    assert terms.count("imdb:" + a) == 2 and terms.count("imdb:" + b) == 1


async def test_library_failure_is_503_retry_after_30(api, imdb, radarr):
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    radarr.fail("/api/v3/movie", status=500)
    r = await get_chart(api, "imdb-top", status=503)
    assert r.headers["Retry-After"] == "30"


async def test_a_chart_says_its_source_and_group(api, imdb, radarr, sonarr):
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    body = await get_chart(api, "imdb-top")
    assert (body["source"], body["group"]) == ("IMDb", "top")
    body = await get_chart(api, "genre-Drama")
    assert (body["title"], body["source"], body["group"]) == ("Drama", "IMDb", "genre")


async def test_best_picture_winners_newest_first_without_a_rank(api, imdb, radarr):
    won = ("ev0000003", "bestPicture", True)
    old = movie(imdb, radarr, 1, year=1972, awards=[won])
    new = movie(imdb, radarr, 2, year=2024, awards=[won, ("ev0000003", "bestDirector", True)])
    mid = movie(imdb, radarr, 3, year=1999, awards=[won])
    movie(imdb, radarr, 4, year=2023, awards=[("ev0000003", "bestPicture", False)])  # nominated only
    movie(imdb, radarr, 5, year=2022, awards=[("ev0000003", "bestDirector", True)])  # another category
    movie(imdb, radarr, 6, year=2021, awards=[("ev0000292", "bestPicture", True)])  # another event
    body = await get_chart(api, "oscars-best-picture")
    assert (body["title"], body["source"], body["group"]) == ("Best Picture Winners", "Oscars", "canon")
    [sec] = body["sections"]
    # chronological, newest first: no rank, so the clients draw no #badge
    assert [(r["imdb_id"], r["rank"]) for r in sec["results"]] == [(new, None), (mid, None), (old, None)]
    assert [v for v, _ in imdb.requests] == [
        {"types": ["movie"], "event": "ev0000003", "category": "bestPicture", "n": 250}]
    assert imdb.errors == []


# ---------------------------------------------------------------- added


async def test_added_comes_from_the_library_and_its_60s_cache(api, imdb, radarr, clock, monkeypatch):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1, library=True)
    b = movie(imdb, radarr, 2)
    imdb.set_chart("TOP_RATED_MOVIES", [a, b])

    async def added():
        res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
        return {r["imdb_id"]: r["added"] for r in res}

    assert await added() == {a: True, b: False}
    # b goes into the library behind reel-api's back: cached ids for LIBRARY_TTL
    radarr.add_movie(movie_obj(6002, "Film 2", imdb=b))
    clock.t += charts_mod.LIBRARY_TTL - 1
    assert await added() == {a: True, b: False}
    assert radarr.count("/api/v3/movie", "GET") == 1
    clock.t += 1
    assert await added() == {a: True, b: True}
    assert radarr.count("/api/v3/movie", "GET") == 2
    # the resolutions themselves were cached all along
    assert radarr.count("/api/v3/movie/lookup") == 2


async def test_an_add_through_reel_api_flips_added_at_once(api, imdb, radarr, clock, monkeypatch):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert res[0]["added"] is False
    r = await api.post("/api/library", json={"id": "6001", "type": "movie"})
    assert r.status_code == 202, r.text
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert res[0]["added"] is True
    # and the undo flips it back without waiting for LIBRARY_TTL
    r = await api.delete("/api/library/movie/6001", params={"undo": r.json()["undo"]})
    assert r.status_code == 200, r.text
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert res[0]["added"] is False


# ---------------------------------------------------------------- caches and failures


async def test_list_ttl(api, imdb, radarr, clock, monkeypatch):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    await get_chart(api, "imdb-top")
    b = movie(imdb, radarr, 2)
    imdb.set_chart("TOP_RATED_MOVIES", [b, a])
    clock.t += charts_mod.LIST_TTL - 1
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert [r["imdb_id"] for r in res] == [a] and len(imdb.requests) == 2  # one per kind
    clock.t += 1
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert [r["imdb_id"] for r in res] == [b, a] and len(imdb.requests) == 4


async def test_resolve_ttl(api, imdb, radarr, clock, monkeypatch):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    await get_chart(api, "imdb-top")
    radarr.set_lookup("imdb:" + a, [movie_obj(6001, "Film 1 (Renamed)", imdb=a)])
    clock.t += charts_mod.RESOLVE_TTL - 1
    api.app_module.charts._lists.clear()  # the list may refresh; the resolution may not
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert res[0]["title"] == "Film 1" and radarr.count("/api/v3/movie/lookup") == 1
    clock.t += 1
    res = (await get_chart(api, "imdb-top"))["sections"][0]["results"]
    assert res[0]["title"] == "Film 1 (Renamed)" and radarr.count("/api/v3/movie/lookup") == 2


async def test_a_title_neither_arr_knows_is_cached_as_unknown(api, imdb, radarr, sonarr):
    a = movie(imdb, radarr, 1, resolve=False)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    assert (await get_chart(api, "imdb-top"))["sections"][0]["results"] == []
    assert (await get_chart(api, "imdb-top"))["sections"][0]["results"] == []
    assert radarr.count("/api/v3/movie/lookup") == sonarr.count("/api/v3/series/lookup") == 1


@pytest.mark.parametrize("fault", [
    {"status": 500}, {"status": 403}, {"exc": httpx.ReadTimeout("slow")},
    {"errors": [{"message": "boom"}]}, {"body": {"data": None}},
], ids=["500", "403", "timeout", "graphql-errors", "no-data"])
async def test_imdb_down_with_nothing_cached_is_503(api, imdb, radarr, fault, caplog):
    imdb.fail(**fault, times=2)  # both kinds' lists
    r = await get_chart(api, "imdb-top", status=503)
    assert r.headers["Retry-After"] == "300"
    assert r.json()["error"] == "temporarily_unavailable"
    assert "charts: imdb" in caplog.text


async def test_stale_list_is_served_when_imdb_fails(api, imdb, radarr, clock, monkeypatch, caplog):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    first = await get_chart(api, "imdb-top")
    clock.t += charts_mod.LIST_TTL + 1
    imdb.fail(status=502, times=2)
    assert await get_chart(api, "imdb-top") == first
    assert "charts imdb-top/movie refresh failed, serving stale" in caplog.text
    # the stale entries keep their old timestamp: the next request tries IMDb again
    await get_chart(api, "imdb-top")
    assert len(imdb.requests) == 3 * 2


async def test_concurrent_requests_share_one_list_fetch(api, imdb, radarr):
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    tasks = [asyncio.create_task(get_chart(api, "imdb-top")) for _ in range(4)]
    results = await asyncio.gather(*tasks)
    assert len(imdb.requests) == 2  # one per kind
    assert all(r == results[0] for r in results)


# ---------------------------------------------------------------- warm


async def test_warm_builds_every_category_gently(api, imdb, sonarr, radarr, clock, monkeypatch):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1, genres=("Drama",))
    s = show(imdb, sonarr, 1, genres=("Drama",))
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    imdb.set_chart("TOP_RATED_TV_SHOWS", [s])
    ch = api.app_module.charts
    await ch.warm(pause=0.25)
    # one pause per (category, kind), after each — the sites' failing lists' too
    assert clock.sleeps == [0.25] * PAIRS
    # the index filled every IMDb list once; the per-category pass reused them
    assert len(imdb.requests) == IMDB_PAIRS
    assert radarr.count("/api/v3/movie/lookup") == 1 and sonarr.count("/api/v3/series/lookup") == 1
    # a request afterwards costs nothing upstream but the library ids
    await get_chart(api, "genre-Drama")
    assert len(imdb.requests) == IMDB_PAIRS
    assert radarr.count("/api/v3/movie/lookup") == 1


async def test_warm_margin_refreshes_only_what_expires_soon(api, imdb, radarr, sonarr, clock, monkeypatch):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1, genres=())
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    ch = api.app_module.charts
    await ch.warm(pause=0)
    assert len(imdb.requests) == IMDB_PAIRS
    # fresh entries, small margin: nothing refetched
    clock.t += 3600
    await ch.warm(margin=3600, pause=0)
    assert len(imdb.requests) == IMDB_PAIRS and radarr.count("/api/v3/movie/lookup") == 1
    # the lists expire within the margin, the resolutions don't
    clock.t += charts_mod.LIST_TTL - 2 * 3600
    await ch.warm(margin=3600 + 1, pause=0)
    assert len(imdb.requests) == 2 * IMDB_PAIRS
    assert radarr.count("/api/v3/movie/lookup") == 1
    # resolutions within the margin are re-looked-up too
    await ch.warm(margin=charts_mod.RESOLVE_TTL, pause=0)
    assert radarr.count("/api/v3/movie/lookup") == 2


async def test_warm_survives_failures(api, imdb, radarr, sonarr, clock, monkeypatch, caplog):
    clock.install(monkeypatch, charts_mod)
    a = movie(imdb, radarr, 1)
    imdb.set_chart("TOP_RATED_MOVIES", [a])
    fail_when(imdb, lambda v: True)  # IMDb down for the whole pass
    ch = api.app_module.charts
    await ch.warm(pause=0)  # must not raise
    assert "warm-up of the index failed" in caplog.text
    assert "warm-up of imdb-top/movie failed" in caplog.text
    assert "warm-up of genre-Western/tv failed" in caplog.text
    # every category was still attempted (index + one per pair)
    assert len(imdb.requests) == 2 * IMDB_PAIRS
    # a lookup failing mid-pass costs that title only
    imdb.route.side_effect = imdb._handle
    radarr.set_lookup("imdb:" + a, httpx.Response(500))
    await ch.warm(pause=0)
    assert (charts_mod.categories()[0]["key"], "movie") in ch._lists
    assert ("movie", a) not in ch._resolved


async def test_non_json_200_from_imdb_with_nothing_cached_is_503(make_api, imdb, radarr):
    """A 200 whose body isn't JSON (captive portal, CDN/edge error page,
    truncated body) is an IMDb failure like a 5xx: 503 + Retry-After 300
    (test_imdb_down_with_nothing_cached_is_503)."""
    imdb.route.side_effect = lambda request: httpx.Response(200, text="<html>edge error</html>")
    async with make_api(raise_app_exceptions=False) as api:
        r = await get_chart(api, "imdb-top", status=503)
    assert r.headers.get("Retry-After") == "300"
    assert r.json()["error"] == "temporarily_unavailable"


async def test_stale_list_is_served_when_imdb_answers_non_json(make_api, imdb, radarr, clock, monkeypatch):
    """...and with an expired list cached, that list is served as stale, as
    for a 5xx (test_stale_list_is_served_when_imdb_fails)."""
    clock.install(monkeypatch, charts_mod)
    imdb.set_chart("TOP_RATED_MOVIES", [movie(imdb, radarr, 1)])
    async with make_api(raise_app_exceptions=False) as api:
        first = await get_chart(api, "imdb-top")
        clock.t += charts_mod.LIST_TTL + 1
        imdb.route.side_effect = lambda request: httpx.Response(200, text="<html>edge error</html>")
        assert await get_chart(api, "imdb-top") == first
