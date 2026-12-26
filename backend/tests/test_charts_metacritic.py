"""Metacritic's lists (charts.py): list pages -> each title page's IMDb id
(kept in the state dir, `metacritic.json`) -> the same way on as Letterboxd's
lists, whose file covers what the two share (gaps, failures, restarts).

Metacritic is MetacriticSim (tests/support/metacritic.py); the last tests check
real pages (tests/recorded/metacritic/, fetched by tests/fetch_fixtures.py,
never committed) parse like the fake's, with an oracle that reads their markup
with html.parser and their data as the JSON it is.
"""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser

import httpx
import pytest

from reel_api import charts as charts_mod
from reel_api import statefile
from tests.support.fetched import require
from tests.support.imdb import ImdbSim
from tests.support.letterboxd import LetterboxdSim
from tests.support.metacritic import LISTS, McTitle, MetacriticSim
from tests.support.metacritic import REC as RECORDED_METACRITIC
from tests.test_charts import get_chart, get_index, movie, show

FILMS, SHOWS = "browse/movie", "browse/tv"
SITE = charts_mod._Metacritic


@pytest.fixture
def imdb(upstream):
    return ImdbSim(upstream)


@pytest.fixture
def metacritic(upstream):
    LetterboxdSim(upstream)  # no lists: the index leaves its cards out
    return MetacriticSim(upstream)


def films(imdb, radarr, n: int) -> list[McTitle]:
    return [McTitle(f"movie/film-{i}", f"Film {i}", imdb=movie(imdb, radarr, i)) for i in range(1, n + 1)]


def shows(imdb, sonarr, n: int) -> list[McTitle]:
    return [McTitle(f"tv/series-{i}", f"Series {i}", imdb=show(imdb, sonarr, i)) for i in range(1, n + 1)]


def ranks(body, kind: str) -> list[tuple[str, int]]:
    [sec] = [s for s in body["sections"] if s["type"] == kind]
    return [(r["imdb_id"], r["rank"]) for r in sec["results"]]


async def test_the_top_250_of_each_kind_in_metacritics_order(api, imdb, radarr, sonarr, metacritic):
    fs, ss = films(imdb, radarr, 260), shows(imdb, sonarr, 60)
    metacritic.add_list(FILMS, fs)
    metacritic.add_list(SHOWS, ss)
    body = await get_chart(api, "metacritic-top")
    assert (body["title"], body["source"], body["group"]) == ("Top 250", "Metacritic", "top")
    assert [(s["type"], s["title"]) for s in body["sections"]] == [("movie", "Movies"), ("tv", "Shows")]
    # by position: Metacritic prints "1." at every title that shares the first place
    assert ranks(body, "movie") == [(f.imdb, i) for i, f in enumerate(fs[:250], 1)]
    assert ranks(body, "tv") == [(s.imdb, i) for i, s in enumerate(ss, 1)]
    # as many pages as 250 films need, or as the list has
    assert sorted(p for p in metacritic.requests if p.startswith("/browse/")) == [
        "/browse/movie/", *(f"/browse/movie/?page={n}" for n in (2, 3, 4, 5)), "/browse/tv/", "/browse/tv/?page=2"]
    # each title's page once, nothing the page's header links
    assert sorted(metacritic.title_requests()) == sorted(f"/{t.slug}/" for t in [*fs[:250], *ss])
    assert (await get_index(api))["metacritic-top"]["count"] == 310


async def test_only_a_titles_own_id_counts_and_one_without_is_left_out(api, imdb, radarr, metacritic, caplog):
    """A page's data names pictures after other films' ids; "Apocalypse Now
    Redux" is the one of Metacritic's first 250 films without an id (Dec 2026)."""
    a, b = films(imdb, radarr, 2)
    redux = McTitle("movie/apocalypse-now-redux", "Apocalypse Now Redux")
    metacritic.add_list(FILMS, [a, redux, b])
    assert ranks(await get_chart(api, "metacritic-top"), "movie") == [(a.imdb, 1), (b.imdb, 3)]
    assert "charts: metacritic title movie/apocalypse-now-redux has no IMDb id" in caplog.text


async def test_a_film_in_cinemas_now_keeps_its_place(api, imdb, radarr, metacritic):
    """Its card starts with a ribbon, not with the link."""
    a, b, c = films(imdb, radarr, 3)
    b.in_theaters = True
    metacritic.add_list(FILMS, [a, b, c])
    assert ranks(await get_chart(api, "metacritic-top"), "movie") == [(a.imdb, 1), (b.imdb, 2), (c.imdb, 3)]


async def test_a_title_of_the_other_kind_comes_from_the_arr_that_knows_it(api, imdb, radarr, sonarr, metacritic):
    """Metacritic's best movie is Dekalog, a miniseries, and its shows include TV films (Dec 2026)."""
    [f], [s] = films(imdb, radarr, 1), shows(imdb, sonarr, 1)
    dekalog = McTitle("movie/dekalog-1988", "Dekalog", imdb=show(imdb, sonarr, 2, kind="tvMiniSeries", library=True))
    tv_film = McTitle("tv/the-normal-heart", "The Normal Heart", imdb=movie(imdb, radarr, 2))
    metacritic.add_list(FILMS, [dekalog, f])
    metacritic.add_list(SHOWS, [tv_film, s])
    body = await get_chart(api, "metacritic-top")
    # each a result of its own kind, `added` read off that arr's library
    assert {sec["type"]: [(r["type"], r["id"], r["rank"], r["added"]) for r in sec["results"]]
            for sec in body["sections"]} == {
        "movie": [("tv", "8002", 1, True), ("movie", "6001", 2, False)],
        "tv": [("movie", "6002", 1, False), ("tv", "8001", 2, False)]}


async def test_ids_and_lists_survive_a_restart_in_a_file_of_their_own(make_api, imdb, radarr, sonarr, metacritic,
                                                                      caplog):
    [f], [s] = films(imdb, radarr, 1), shows(imdb, sonarr, 1)
    metacritic.add_list(FILMS, [f])
    metacritic.add_list(SHOWS, [s])
    async with make_api() as api:
        first = await get_chart(api, "metacritic-top")
    assert json.loads((statefile.state_dir() / "metacritic.json").read_text()) == {
        "films": {f.slug: f.imdb, s.slug: s.imdb}, "lists": {FILMS: [f.slug], SHOWS: [s.slug]}}
    metacritic.fail("/browse/movie/", status=403)
    metacritic.fail("/browse/tv/", status=None, exc=httpx.ConnectError("no route"))
    async with make_api() as api:
        assert await get_chart(api, "metacritic-top") == first
    assert sorted(metacritic.title_requests()) == [f"/{f.slug}/", f"/{s.slug}/"]
    assert "charts: metacritic browse/movie failed, serving the saved copy: metacritic HTTP 403" in caplog.text
    assert "charts: metacritic browse/tv failed, serving the saved copy: metacritic unreachable: no route" in caplog.text


async def test_a_full_disk_costs_the_saved_copy_not_the_list(api, imdb, radarr, metacritic, monkeypatch, caplog):
    def full(path, obj):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(statefile, "write_json_atomic", full)
    [f] = films(imdb, radarr, 1)
    metacritic.add_list(FILMS, [f])
    assert ranks(await get_chart(api, "metacritic-top"), "movie") == [(f.imdb, 1)]
    assert "charts: could not save metacritic.json: [Errno 28] No space left on device" in caplog.text


async def test_a_changed_list_page_is_an_error_not_an_empty_list(api, imdb, radarr, metacritic, caplog):
    metacritic.add_list(FILMS, films(imdb, radarr, 1))
    real = metacritic._list_page
    metacritic._list_page = lambda path, page: real(path, page).replace("filter-results", "results")
    await get_chart(api, "metacritic-top", status=503)
    assert "metacritic list page without titles (markup changed?)" in caplog.text
    assert not (statefile.state_dir() / "metacritic.json").exists()


# ---------------------------------------------------------------- real pages (recorded) vs the fake


class _Oracle(HTMLParser):
    """Reads a page the way a browser would: the first link of each list card,
    the numbers under the list, and the page's data."""

    def __init__(self):
        super().__init__()
        self.slugs: list[str] = []
        self.numbers: list[int] = []
        self._card = self._nav = self._data = False
        self.data = ""

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("data-testid") == "filter-results":
            self._card = True
        elif self._card and tag == "a":
            self.slugs.append(a["href"].strip("/"))
            self._card = False
        if tag == "nav" and a.get("data-testid") == "navigation-pagination":
            self._nav = True
        self._data = tag == "script" and a.get("id") == "__NUXT_DATA__"

    def handle_endtag(self, tag):
        if tag == "nav":
            self._nav = False

    def handle_data(self, data):
        if self._nav and data.strip().isdecimal():
            self.numbers.append(int(data))
        if self._data:
            self.data += data

    @property
    def imdb(self) -> set[str]:
        """Every `imdbId` in the page's data: a flat array whose objects name their values by index."""
        flat = json.loads(self.data)
        return {flat[o["imdbId"]] for o in flat if isinstance(o, dict) and "imdbId" in o}


def oracle(page: str) -> _Oracle:
    o = _Oracle()
    o.feed(page)
    return o


def recorded(name: str) -> str:
    return require(RECORDED_METACRITIC / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("name", LISTS)
def test_a_real_list_page_reads_like_a_browser_reads_it(name):
    page, site, path = recorded(name), SITE(), json.loads(recorded("meta.json"))[name]["path"]
    o, kind = oracle(page), path.removeprefix("browse/")
    assert len(o.slugs) == len(set(o.slugs)) == 50 and all(re.fullmatch(kind + r"/[^/]+", s) for s in o.slugs)
    assert site.slugs(page) == o.slugs
    assert site.pages(path, page) == max(o.numbers) >= 5  # the first 250 are there


@pytest.mark.parametrize("name", ["movie.html", "tv.html"])
def test_a_real_title_page_has_one_id_its_own(name):
    page, want = recorded(name), json.loads(recorded("meta.json"))[name]["imdb"]
    assert oracle(page).imdb == {want} == set(SITE.imdb.findall(page))


def test_the_fake_pages_read_like_the_real_ones(upstream):
    sim, site = MetacriticSim(upstream), SITE()
    ts = [McTitle(f"tv/s-{i}", f"S {i} & Co", imdb=f"tt{1_000_000 + i}", in_theaters=i % 7 == 0) for i in range(230)]
    sim.add_list(SHOWS, ts)
    for page in (1, 3, 5):
        text = sim._list_page(SHOWS, page)
        o = oracle(text)
        assert site.slugs(text) == o.slugs == [t.slug for t in ts[(page - 1) * 50:page * 50]]
        assert site.pages(SHOWS, text) == max(o.numbers) == 5
    for t in (ts[0], McTitle("movie/m", "M", imdb="tt2000000")):
        text = sim._title_page(t)
        assert oracle(text).imdb == {t.imdb} == set(SITE.imdb.findall(text))
