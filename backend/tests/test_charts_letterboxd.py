"""The Letterboxd lists (charts.py): list pages -> each film page's IMDb id
(kept in the state dir, `letterboxd.json`) -> IMDb's titles(ids:) -> the
usual Sonarr/Radarr resolution.

Letterboxd is LetterboxdSim (tests/support/letterboxd.py); the last tests
check real pages (tests/recorded/letterboxd/, fetched by
tests/fetch_fixtures.py, never committed) parse like the fake's, with an
oracle that reads them with html.parser rather than the product's regexes.
"""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser

import pytest

from reel_api import charts as charts_mod
from reel_api import statefile
from tests.support.fetched import require
from tests.support.imdb import ImdbSim
from tests.support.letterboxd import REC as RECORDED_LETTERBOXD
from tests.support.letterboxd import LbFilm, LetterboxdSim
from tests.support.metacritic import MetacriticSim
from tests.test_charts import get_chart, get_index, movie, show, thumb

TOP = "official/list/letterboxds-top-500-films"
MINI = "official/list/top-250-miniseries"
SIGHT = "sightsoundmag/list/sight-and-sounds-greatest-films-of-all-time"
AFI = "afi/list/afis-100-years100-movies-10th-anniversary"
SITE = charts_mod._Letterboxd


@pytest.fixture
def imdb(upstream):
    return ImdbSim(upstream)


@pytest.fixture
def letterboxd(upstream):
    MetacriticSim(upstream)  # no lists: the index leaves its card out
    return LetterboxdSim(upstream)


def films(imdb, radarr, n: int, start: int = 1, **kw) -> list[LbFilm]:
    """n films IMDb and Radarr know, as Letterboxd lists them."""
    return [LbFilm(f"film-{i}", f"Film {i}", 2000, imdb=movie(imdb, radarr, i, **kw)) for i in range(start, start + n)]


def results(body, kind: str = "movie") -> list[tuple[str, int]]:
    [sec] = [s for s in body["sections"] if s["type"] == kind]
    return [(r["imdb_id"], r["rank"]) for r in sec["results"]]


def titles_calls(imdb) -> list[list[str]]:
    return [v["ids"] for v, _ in imdb.requests if "ids" in v]


# ---------------------------------------------------------------- lists


async def test_a_list_in_its_order_with_imdb_data(api, imdb, radarr, letterboxd):
    fs = films(imdb, radarr, 3, rating=7.5)
    letterboxd.add_list(AFI, [fs[2], fs[0], fs[1]])
    body = await get_chart(api, "afi-100")
    assert (body["title"], body["source"], body["group"]) == ("100 Greatest American Films", "AFI", "canon")
    assert results(body) == [(fs[2].imdb, 1), (fs[0].imdb, 2), (fs[1].imdb, 3)]
    r = body["sections"][0]["results"][0]
    assert r["rating"] == 7.5 and r["title"] == "Film 3" and r["id"] == "6003" and r["added"] is False
    # each film page once, then one IMDb request for all of them, in list order
    assert sorted(letterboxd.film_requests()) == [f"/film/film-{i}/" for i in (1, 2, 3)]
    assert titles_calls(imdb) == [[fs[2].imdb, fs[0].imdb, fs[1].imdb]]


async def test_the_top_250_reads_the_first_three_pages_of_the_500(api, imdb, radarr, sonarr, letterboxd):
    fs = films(imdb, radarr, 320)
    letterboxd.add_list(TOP, fs)
    mini = [LbFilm(f"mini-{i}", f"Series {i}", 2000, imdb=show(imdb, sonarr, i, kind="tvMiniSeries")) for i in (2, 1)]
    letterboxd.add_list(MINI, mini)
    body = await get_chart(api, "letterboxd-top")
    assert (body["title"], body["source"], body["group"]) == ("Top 250", "Letterboxd", "top")
    assert results(body) == [(f.imdb, i) for i, f in enumerate(fs[:250], 1)]
    pages = [p for p in letterboxd.requests if p.startswith(f"/{TOP}/")]
    assert sorted(pages) == [f"/{TOP}/", f"/{TOP}/page/2/", f"/{TOP}/page/3/"]
    assert len(letterboxd.film_requests()) == 250 + 2
    assert [f.imdb for f in fs[:250]] in titles_calls(imdb)
    # its shows are the miniseries it ranks, found by Sonarr like any show, under that name
    assert results(body, "tv") == [(m.imdb, i) for i, m in enumerate(mini, 1)]
    assert [(s["type"], s["title"]) for s in body["sections"]] == [("movie", "Movies"), ("tv", "Miniseries")]


async def test_a_list_of_264_reads_every_page_and_asks_imdb_250_ids_at_a_time(api, imdb, radarr, letterboxd):
    fs = films(imdb, radarr, 264)
    letterboxd.add_list(SIGHT, fs)
    body = await get_chart(api, "sight-and-sound")
    assert len(results(body)) == 264 and results(body)[-1] == (fs[-1].imdb, 264)
    assert [len(ids) for ids in titles_calls(imdb)] == [250, 14]
    assert imdb.errors == []


async def test_sonarr_down_costs_a_film_list_its_series_only(api, imdb, radarr, sonarr, letterboxd, caplog):
    [f] = films(imdb, radarr, 1)
    series = LbFilm("series", "Series 1", 1998, imdb=show(imdb, sonarr, 1, kind="tvMiniSeries"))
    letterboxd.add_list(SIGHT, [series, f])
    sonarr.fail("/api/v3/series", status=500)
    assert results(await get_chart(api, "sight-and-sound")) == [(f.imdb, 2)]
    assert "charts: sight-and-sound/movie without its tv titles: " in caplog.text
    assert results(await get_chart(api, "sight-and-sound")) == [(series.imdb, 1), (f.imdb, 2)]


async def test_the_index_card_of_a_list(api, imdb, radarr, letterboxd):
    fs = films(imdb, radarr, 4)
    letterboxd.add_list(AFI, fs)
    idx = await get_index(api)
    assert idx["afi-100"] == {"key": "afi-100", "title": "100 Greatest American Films", "source": "AFI",
                              "group": "canon", "types": ["movie"], "count": 4,
                              "posters": [thumb(f.imdb) for f in fs[:charts_mod.PREVIEW]]}
    # the other two lists don't exist here: left out, the index still answers
    assert "letterboxd-top" not in idx and "sight-and-sound" not in idx


# ---------------------------------------------------------------- films without an IMDb id


async def test_a_film_without_an_imdb_link_is_left_out_and_asked_again(api, imdb, radarr, letterboxd, clock,
                                                                       monkeypatch, caplog):
    clock.install(monkeypatch, charts_mod)
    a, b = films(imdb, radarr, 2)
    odd = LbFilm("no-imdb", "Odd", 1999)
    letterboxd.add_list(AFI, [a, odd, b])
    # the list keeps Letterboxd's numbers: the gap stays
    assert results(await get_chart(api, "afi-100")) == [(a.imdb, 1), (b.imdb, 3)]
    assert "charts: letterboxd title no-imdb has no IMDb id" in caplog.text
    clock.t += charts_mod.LIST_TTL
    await get_chart(api, "afi-100")
    assert sorted(letterboxd.film_requests()) == ["/film/film-1/", "/film/film-2/", "/film/no-imdb/",
                                                  "/film/no-imdb/"]


async def test_a_failing_film_page_costs_that_film_until_the_next_refresh(api, imdb, radarr, letterboxd, clock,
                                                                          monkeypatch, caplog):
    clock.install(monkeypatch, charts_mod)
    a, b = films(imdb, radarr, 2)
    letterboxd.add_list(AFI, [a, b])
    letterboxd.fail("/film/film-2/", status=403)
    assert results(await get_chart(api, "afi-100")) == [(a.imdb, 1)]
    assert "charts: letterboxd title film-2: letterboxd HTTP 403" in caplog.text
    clock.t += charts_mod.LIST_TTL
    assert results(await get_chart(api, "afi-100")) == [(a.imdb, 1), (b.imdb, 2)]


# ---------------------------------------------------------------- the state file


async def test_film_ids_and_the_list_survive_a_restart(make_api, imdb, radarr, letterboxd, caplog):
    fs = films(imdb, radarr, 3)
    letterboxd.add_list(AFI, fs)
    async with make_api() as api:
        first = await get_chart(api, "afi-100")
    saved = json.loads((statefile.state_dir() / SITE.state).read_text())
    assert saved == {"films": {f.slug: f.imdb for f in fs}, "lists": {AFI: [f.slug for f in fs]}}
    # a new process: the film pages are known; Letterboxd refusing the list
    # (Cloudflare) serves the saved copy
    letterboxd.fail(f"/{AFI}/", status=403)
    async with make_api() as api:
        assert await get_chart(api, "afi-100") == first
    assert len(letterboxd.film_requests()) == 3
    assert f"charts: letterboxd {AFI} failed, serving the saved copy: letterboxd HTTP 403" in caplog.text


async def test_an_unreadable_state_file_starts_empty(api, imdb, radarr, letterboxd, caplog):
    (statefile.state_dir() / SITE.state).write_text("{not json")
    fs = films(imdb, radarr, 1)
    letterboxd.add_list(AFI, fs)
    assert results(await get_chart(api, "afi-100")) == [(fs[0].imdb, 1)]
    assert f"charts: {SITE.state} unreadable, starting empty" in caplog.text
    assert json.loads((statefile.state_dir() / SITE.state).read_text())["films"] == {"film-1": fs[0].imdb}


# ---------------------------------------------------------------- failures


async def test_letterboxd_down_with_nothing_saved_is_503(api, imdb, radarr, letterboxd, caplog):
    letterboxd.add_list(AFI, films(imdb, radarr, 1))
    letterboxd.fail(f"/{AFI}/", status=403)
    r = await get_chart(api, "afi-100", status=503)
    assert r.json()["error"] == "temporarily_unavailable" and r.headers["Retry-After"] == "300"
    assert "charts: letterboxd HTTP 403" in caplog.text


async def test_a_list_page_without_films_is_an_error_not_an_empty_list(api, imdb, radarr, letterboxd, caplog):
    """A markup change must not quietly empty the list (and save that)."""
    letterboxd.add_list(AFI, films(imdb, radarr, 1))
    real = letterboxd._list_page
    letterboxd._list_page = lambda path, page: re.sub(r'data-item-slug="[^"]*"', "", real(path, page))
    await get_chart(api, "afi-100", status=503)
    assert "letterboxd list page without titles (markup changed?)" in caplog.text
    assert not (statefile.state_dir() / SITE.state).exists()


# ---------------------------------------------------------------- real pages (recorded) vs the fake


class _Oracle(HTMLParser):
    """Reads a page the way a browser would: the slug of each list entry, the
    page numbers the pagination links, and the IMDb link of a film page."""

    def __init__(self):
        super().__init__()
        self.slugs: list[str] = []
        self.pages: set[int] = set()
        self.imdb: list[str] = []
        self._entry = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "li" and "posteritem" in (a.get("class") or "").split():
            self._entry = True
        elif self._entry and a.get("data-item-slug"):
            self.slugs.append(a["data-item-slug"])
            self._entry = False
        if tag == "a":
            m = re.fullmatch(r"/[^?#]+/page/(\d+)/", a.get("href") or "")
            if m:
                self.pages.add(int(m.group(1)))
            if a.get("data-track-action") == "IMDb":
                self.imdb.append(a["href"])


def oracle(page: str) -> _Oracle:
    o = _Oracle()
    o.feed(page)
    return o


def recorded(name: str) -> str:
    return require(RECORDED_LETTERBOXD / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("name,pages", [("list-paged.html", True), ("list-single.html", False)])
def test_a_real_list_page_reads_like_a_browser_reads_it(name, pages):
    page = recorded(name)
    o = oracle(page)
    assert len(o.slugs) == 100 and len(set(o.slugs)) == 100
    assert SITE().slugs(page) == o.slugs
    path = json.loads(recorded("meta.json"))[name]["path"]
    linked = {int(n) for n in re.findall(rf'href="/{re.escape(path)}/page/(\d+)/"', page)}
    assert linked == o.pages and bool(linked) == pages


def test_a_real_film_page_links_its_imdb_id():
    page = recorded("film.html")
    [href] = oracle(page).imdb
    want = re.search(r"/title/(tt\d+)/", href).group(1)
    assert SITE.imdb.search(page).group(1) == want == json.loads(recorded("meta.json"))["film.html"]["imdb"]


def test_the_fake_pages_read_like_the_real_ones(upstream):
    """The fake's markup gives the oracle what it gives the product."""
    sim = LetterboxdSim(upstream)
    fs = [LbFilm(f"f-{i}", f"F {i}", 2000, imdb=f"tt{1000 + i}") for i in range(230)]
    sim.add_list("u/list/x", fs)
    for page in (1, 2, 3):
        html = sim._list_page("u/list/x", page)
        o = oracle(html)
        assert SITE().slugs(html) == o.slugs == [f.slug for f in fs[(page - 1) * 100:page * 100]]
        assert max(o.pages | {page}) == 3  # the last page links no page after itself
    film = sim._film_page(fs[0])
    assert oracle(film).imdb == ["http://www.imdb.com/title/tt1000/maindetails"]
    assert SITE.imdb.search(film).group(1) == "tt1000"
