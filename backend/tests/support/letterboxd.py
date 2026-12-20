"""A fake of the Letterboxd pages charts.py reads, mocked at https://letterboxd.com
with the markup of Dec 2026 (trimmed from real pages; test_charts_letterboxd.py
checks the real ones, recorded by tests/fetch_fixtures.py, parse like it):

  * a list page, `/<owner>/list/<name>/` and `/<owner>/list/<name>/page/<n>/`:
    100 films a page, each an `<li class="posteritem numbered-list-item" …>`
    around a LazyPoster `<div … data-item-name="Title (Year)"
    data-item-slug="slug" …>` and its number; the pagination links the next
    pages, an ellipsis and the last one. A page past the last is an empty
    list page (200, measured);
  * a film page, `/film/<slug>/`: `<body … data-tmdb-id>` and the "More at
    IMDb TMDB" links (an IMDb-less film has only TMDB's).

Anything else is Letterboxd's 404 page. `fail(prefix, status=|exc=, times=)`
answers the next requests under a path prefix with Cloudflare's challenge
page (403 by default) or raises; `requests` records every path asked for.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from pathlib import Path

import httpx

URL = "https://letterboxd.com"
PER_PAGE = 100
# real pages, recorded by tests/fetch_fixtures.py (git-ignored): a list page
# with pagination, a one-page list, a film page, and meta.json (their paths)
REC = Path(__file__).resolve().parent.parent / "recorded" / "letterboxd"
NAMES = ("list-paged.html", "list-single.html", "film.html", "meta.json")

NOT_FOUND = "<!DOCTYPE html>\n<html>\n<head>\n\t<title>Letterboxd - Not Found</title>\n</head>\n<body></body>\n</html>\n"
CHALLENGE = ('<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head>'
             "<body></body></html>")

_ITEM = (
    '<li class="posteritem numbered-list-item" data-owner-rating="0" data-object-id="filmListEntry:{eid}" '
    'data-object-name="list" > <div class="react-component" data-component-class="LazyPoster" '
    'data-request-poster-metadata="true" data-likeable="true" data-watchable="true" data-rateable="true" '
    'data-image-width="125" data-image-height="187" data-item-name="{name}" data-item-slug="{slug}" '
    'data-item-link="/film/{slug}/" data-item-full-display-name="{name}" data-target-link="/film/{slug}/" '
    'data-details-endpoint="/film/{slug}/json/"> <div class="poster film-poster"> '
    '<img src="https://s.ltrbxd.com/static/img/empty-poster-125.png" class="image" width="125" height="187" '
    'alt="{title}"/> <span class="frame"><span class="frame-title"></span></span> </div> </div> '
    '<p class="list-number">{n}</p> </li>\n'
)


@dataclass
class LbFilm:
    slug: str
    title: str
    year: int | None = 2000
    imdb: str | None = None  # None: a film page without an IMDb link
    tmdb: int = 1


class LetterboxdSim:
    def __init__(self, router):
        self.lists: dict[str, list[str]] = {}  # path (no slashes around) -> slugs in list order
        self.films: dict[str, LbFilm] = {}
        self.requests: list[str] = []
        self._faults: list[tuple[str, int | None, Exception | None]] = []
        self.route = router.get(url__startswith=URL + "/").mock(side_effect=self._handle)

    def add_list(self, path: str, films: list[LbFilm]) -> None:
        for f in films:
            self.films.setdefault(f.slug, f)
        self.lists[path.strip("/")] = [f.slug for f in films]

    def fail(self, prefix: str, *, status: int | None = 403, exc: Exception | None = None, times: int = 1) -> None:
        self._faults.extend([(prefix, status, exc)] * times)

    def film_requests(self) -> list[str]:
        return [p for p in self.requests if p.startswith("/film/")]

    # ---- HTTP ----
    def _handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.requests.append(path)
        for i, (prefix, status, exc) in enumerate(self._faults):
            if path.startswith(prefix):
                del self._faults[i]
                if exc is not None:
                    raise exc
                return httpx.Response(status, text=CHALLENGE, headers={"content-type": "text/html"})
        m = re.fullmatch(r"/film/([^/]+)/", path)
        if m:
            film = self.films.get(m.group(1))
            return self._html(self._film_page(film)) if film else self._html(NOT_FOUND, 404)
        m = re.fullmatch(r"/(.+?)/(?:page/(\d+)/)?", path)
        if m and m.group(1) in self.lists:
            return self._html(self._list_page(m.group(1), int(m.group(2) or 1)))
        return self._html(NOT_FOUND, 404)

    @staticmethod
    def _html(text: str, status: int = 200) -> httpx.Response:
        return httpx.Response(status, text=text, headers={"content-type": "text/html; charset=UTF-8"})

    def _list_page(self, path: str, page: int) -> str:
        slugs = self.lists[path]
        last = max(1, -(-len(slugs) // PER_PAGE))
        start = (page - 1) * PER_PAGE
        items = "".join(
            _ITEM.format(eid=4_628_479_055 + start + i, slug=s, n=start + i + 1,
                         name=html.escape(self._display(self.films[s])), title=html.escape(self.films[s].title))
            for i, s in enumerate(slugs[start:start + PER_PAGE])
        )
        return (f"<!DOCTYPE html><html><head><title>A list • Letterboxd</title></head><body><section>"
                f'<ul class="js-list-entries poster-list -p125 -grid film-list">\n{items}</ul>'
                f"{self._pagination(path, page, last)}</section></body></html>")

    @staticmethod
    def _display(f: LbFilm) -> str:
        return f"{f.title} ({f.year})" if f.year else f.title

    @staticmethod
    def _pagination(path: str, page: int, last: int) -> str:
        if last == 1:
            return ""

        def href(n):
            return f"/{path}/" if n == 1 else f"/{path}/page/{n}/"

        shown = sorted({1, 2, 3, page - 1, page, page + 1, last} & set(range(1, last + 1)))
        pages, prev = [], 0
        for n in shown:
            if n > prev + 1:
                pages.append('<li class="paginate-page unseen-pages">&hellip;</li>')
            pages.append(f'<li class="paginate-page paginate-current"><span>{n}</span></li>' if n == page
                         else f'<li class="paginate-page"><a href="{href(n)}">{n}</a></li>')
            prev = n
        nxt = (f'<div class="paginate-nextprev"><a class="next" href="{href(page + 1)}">Next</a></div>'
               if page < last else '<div class="paginate-nextprev paginate-disabled"><span class="next">Next</span></div>')
        return f'<div class="pagination"> {nxt} <div class="paginate-pages"> <ul> {" ".join(pages)} </ul> </div> </div>'

    @staticmethod
    def _film_page(f: LbFilm) -> str:
        imdb = (f'<a href="http://www.imdb.com/title/{f.imdb}/maindetails" class="micro-button track-event" '
                'data-track-action="IMDb" target="_blank" >IMDb</a> ') if f.imdb else ""
        return (f"<!DOCTYPE html><html><head><title>{html.escape(f.title)} • Letterboxd</title></head>"
                f'<body class="film backdropped" data-type="film" data-tmdb-type="movie" data-tmdb-id="{f.tmdb}">'
                f'<p class="text-link text-footer"> 100&nbsp;mins &nbsp; More at {imdb}'
                f'<a href="https://www.themoviedb.org/movie/{f.tmdb}/" class="micro-button track-event" '
                'data-track-action="TMDB" target="_blank" >TMDB</a> </p></body></html>')
