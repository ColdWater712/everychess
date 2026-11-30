"""Latest chess news from trusted sources, read from their public RSS feeds.

Only the headline, date, source and a short excerpt are shown, each linking to the original
article. Feeds are fetched at most every CACHE_SECONDS; when a source fails, its last good
copy is kept.
"""

import asyncio
import html
import logging
import re
import time
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime

from defusedxml import ElementTree as ET

log = logging.getLogger("everychess.news")

SOURCES = {
    "chessbase": ("ChessBase", "https://en.chessbase.com/feed"),
    "fide": ("FIDE", "https://www.fide.com/feed"),
}
CACHE_SECONDS = 30 * 60
MAX_BYTES = 2_000_000
EXCERPT_CHARS = 180


@dataclass
class NewsItem:
    source: str
    source_name: str
    title: str
    url: str
    published: datetime | None
    excerpt: str
    image: str | None = None


_cache: dict[str, tuple[float, list[NewsItem]]] = {}
_lock = asyncio.Lock()


def _text(s: str | None) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def _excerpt(s: str) -> str:
    if len(s) <= EXCERPT_CHARS:
        return s
    cut = s[:EXCERPT_CHARS].rsplit(" ", 1)[0]
    return cut.rstrip(",;:.") + "…"


def _date(s: str | None) -> datetime | None:
    try:
        d = parsedate_to_datetime(s) if s else None
    except (TypeError, ValueError):
        return None
    return d.astimezone(UTC) if d and d.tzinfo else d.replace(tzinfo=UTC) if d else None


_IMG_RE = re.compile(r'<img\b[^>]*?\bsrc=["\'](https://[^"\']+)["\']', re.IGNORECASE)


def _image(it) -> str | None:
    enc = it.find("enclosure")
    if enc is not None:
        u = (enc.attrib.get("url") or "").strip()
        t = (enc.attrib.get("type") or "").lower()
        if u.startswith("https://") and (not t or t.startswith("image/")):
            return u
    for child in it:
        tag = child.tag.rsplit("}", 1)[-1].lower()
        if tag in ("thumbnail", "content"):
            u = (child.attrib.get("url") or "").strip()
            medium = (child.attrib.get("medium") or "").lower()
            ctype = (child.attrib.get("type") or "").lower()
            if u.startswith("https://") and (tag == "thumbnail" or medium == "image" or ctype.startswith("image/") or not (medium or ctype)):
                return u
    for child in it:
        tag = child.tag.rsplit("}", 1)[-1].lower()
        if tag in ("description", "encoded") and child.text:
            m = _IMG_RE.search(html.unescape(child.text))
            if m:
                return m.group(1).strip()
    return None


def parse(source: str, xml: bytes) -> list[NewsItem]:
    name = SOURCES[source][0]
    root = ET.fromstring(xml)
    items = []
    for it in root.findall("./channel/item"):
        title = _text(it.findtext("title"))
        url = (it.findtext("link") or "").strip()
        if not title or not url.startswith("https://"):
            continue
        items.append(
            NewsItem(
                source,
                name,
                title,
                url,
                _date(it.findtext("pubDate")),
                _excerpt(_text(it.findtext("description"))),
                _image(it),
            )
        )
    return items


def _download(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "EveryChess news reader", "Accept": "application/rss+xml, application/xml"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.read(MAX_BYTES)


async def source_items(source: str) -> list[NewsItem]:
    now = time.monotonic()
    hit = _cache.get(source)
    if hit and now - hit[0] < CACHE_SECONDS:
        return hit[1]
    try:
        items = parse(source, await asyncio.to_thread(_download, SOURCES[source][1]))
        _cache[source] = (now, items)
        return items
    except Exception:
        log.warning("news feed %s failed", source, exc_info=True)
        if hit:
            # Try again in five minutes, serve the last good copy meanwhile
            _cache[source] = (now - CACHE_SECONDS + 300, hit[1])
            return hit[1]
        return []


async def latest(limit: int) -> list[NewsItem]:
    async with _lock:
        results = await asyncio.gather(*(source_items(s) for s in SOURCES))
    merged = [i for items in results for i in items]
    merged.sort(key=lambda i: i.published or datetime.min.replace(tzinfo=UTC), reverse=True)
    return merged[:limit]
