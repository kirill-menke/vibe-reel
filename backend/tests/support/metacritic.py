"""A fake of the Metacritic pages charts.py reads, mocked at
https://www.metacritic.com with the markup of Dec 2026 (trimmed from real
pages; test_charts_metacritic.py checks the real ones, recorded by
tests/fetch_fixtures.py, parse like it):

  * a list page, `/browse/movie/`, `/browse/tv/` and `…?page=<n>`: 50 titles a
    page, each a `<div data-testid="filter-results">` around the title's link and
    its number (tied titles share one, in an order that changes from one hour to
    the next: the first eleven films are all "1."). A film in cinemas has an "In
    Theaters" ribbon in front of the link. Under the titles the numbers of the
    pages. A page past the last has no titles (200, measured);
  * a title's page, `/movie/<name>/` or `/tv/<name>/`: the page's data in
    `<script id="__NUXT_DATA__">`, a flat JSON array whose objects name their
    values by index, with the title's `imdbId` — and pictures of other films
    named after theirs ("5-tt0092337.jpg"). A show's data also has a link to its
    IMDb page.

httpx's own User-Agent is refused (403, measured), as is a request without one.
Anything else is Metacritic's 404 page. `fail(prefix, status=|exc=, times=)`
answers the next requests under a path prefix with an error or raises;
`requests` records every path (with its query) asked for.
"""

from __future__ import annotations

import html
import json
import re
from dataclasses import dataclass
from pathlib import Path

import httpx

URL = "https://www.metacritic.com"
PER_PAGE = 50
# real pages, recorded by tests/fetch_fixtures.py (git-ignored): a page of the
# films' and of the shows' list, a film's page, a show's page, and meta.json (what they are)
REC = Path(__file__).resolve().parent.parent / "recorded" / "metacritic"
LISTS = ("films.html", "shows.html")
NAMES = (*LISTS, "movie.html", "tv.html", "meta.json")

NOT_FOUND = "<!DOCTYPE html><html><head><title>Page Not Found</title></head><body></body></html>"

_CARD = (
    '<div class="relative overflow-hidden p-4 rounded-lg" data-testid="filter-results">{ribbon}'
    '<a class="grid grid-cols-[5.5rem_auto] text-gray-800" href="/{slug}/" rel="follow" target="_self"><!--[-->'
    '<div class="shrink-0" data-testid="product-image"></div><div class="relative" data-title="{title}">'
    '<h3 data-testid="product-title" class="m-0 text-base font-bold"><span>{n}. </span><span>{title}</span></h3></div>'
    "<!--]--></a></div>\n"
)
_RIBBON = '<span data-testid="in-theaters-ribbon" class="absolute top-3 -right-8 uppercase">In Theaters</span>'


@dataclass
class McTitle:
    slug: str  # "movie/<name>" | "tv/<name>"
    title: str
    imdb: str | None = None  # None: a page without an IMDb id
    in_theaters: bool = False


class MetacriticSim:
    def __init__(self, router):
        self.lists: dict[str, list[McTitle]] = {}  # "browse/movie" -> its titles in order
        self.titles: dict[str, McTitle] = {}
        self.requests: list[str] = []
        self._faults: list[tuple[str, int | None, Exception | None]] = []
        self.route = router.get(url__startswith=URL + "/").mock(side_effect=self._handle)

    def add_list(self, path: str, titles: list[McTitle]) -> None:
        self.titles.update({t.slug: t for t in titles})
        self.lists[path] = titles

    def fail(self, prefix: str, *, status: int | None = 403, exc: Exception | None = None, times: int = 1) -> None:
        self._faults.extend([(prefix, status, exc)] * times)

    def title_requests(self) -> list[str]:
        return [p for p in self.requests if not p.startswith("/browse/")]

    # ---- HTTP ----
    def _handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.raw_path.decode()
        self.requests.append(path)
        for i, (prefix, status, exc) in enumerate(self._faults):
            if path.startswith(prefix):
                del self._faults[i]
                if exc is not None:
                    raise exc
                return self._html("Forbidden", status)
        if request.headers.get("user-agent", "python-httpx").startswith("python-httpx"):
            return self._html("Forbidden", 403)
        m = re.fullmatch(r"/(browse/(?:movie|tv))/(?:\?page=(\d+))?", path)
        if m and m.group(1) in self.lists:
            return self._html(self._list_page(m.group(1), int(m.group(2) or 1)))
        title = self.titles.get(path.strip("/"))
        return self._html(self._title_page(title)) if title else self._html(NOT_FOUND, 404)

    @staticmethod
    def _html(text: str, status: int = 200) -> httpx.Response:
        return httpx.Response(status, text=text, headers={"content-type": "text/html;charset=utf-8"})

    def _list_page(self, path: str, page: int) -> str:
        titles = self.lists[path]
        last = max(1, -(-len(titles) // PER_PAGE))
        start = (page - 1) * PER_PAGE
        cards = "".join(_CARD.format(slug=t.slug, title=html.escape(t.title), n=1 if start + i < 3 else start + i + 1,
                                     ribbon=_RIBBON if t.in_theaters else "<!---->")
                        for i, t in enumerate(titles[start:start + PER_PAGE]))
        # the header links titles of its own, which the list does not hold
        return ('<!DOCTYPE html><html><head><title>Best of All Time - Metacritic</title></head><body>'
                '<header><a href="/movie/in-the-menu/">In the menu</a> <a href="/tv/in-the-menu-too/">Too</a></header>'
                f'<span class="results">{len(titles)} results</span>{cards}{self._pagination(page, last)}</body></html>')

    @staticmethod
    def _pagination(page: int, last: int) -> str:
        shown = sorted({1, page - 1, page, page + 1, last} & set(range(1, last + 1)))
        numbers, prev = [], 0
        for n in shown:
            if n > prev + 1:
                numbers.append('<!--[--><span class="px-2">…</span><!--]-->')
            numbers.append(f'<!--[--><span class="cursor-pointer"><span class="font-bold">{n}</span></span><!--]-->')
            prev = n
        return ('<div data-testid="navigation-pagination"><nav data-testid="navigation-pagination">'
                f'<span data-testid="pagination-arrow-prev"></span><div>{"".join(numbers)}</div>'
                '<span data-testid="pagination-arrow-next"></span></nav></div>')

    @staticmethod
    def _title_page(t: McTitle) -> str:
        # devalue's flat form: an object's fields are indexes into the array
        data: list = [{"title": 1, "related": 2}, t.title, [3], {"id": 4, "filename": 5}, "5-tt0000001", "5-tt0000001.jpg"]
        if t.imdb:
            data[0]["imdbId"] = len(data)
            data.append(t.imdb)
            if t.slug.startswith("tv/"):
                data[0]["imdbUrl"] = len(data)
                data.append(f"https://www.imdb.com/title/{t.imdb}/?ref_=ref_ext_metacritic")
        payload = json.dumps(data, separators=(",", ":")).replace("/", "\\u002F")
        return (f"<!DOCTYPE html><html><head><title>{html.escape(t.title)} Reviews - Metacritic</title></head><body>"
                '<a href="https://www.imdb.com/?ref_=ref_ext_metacritic">IMDb</a>'
                f'<script type="application/json" data-nuxt-data="nuxt-app" data-ssr="true" id="__NUXT_DATA__">{payload}</script>'
                "</body></html>")
