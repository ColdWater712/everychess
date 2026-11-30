import pytest

from app import news

aio = pytest.mark.asyncio(loop_scope="session")

RSS = b"""<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<item><title>Game 5: &lt;b&gt;Sindarov&lt;/b&gt; strikes first</title><link>https://www.fide.com/game-5</link>
<pubDate>Sun, 29 Nov 2026 20:51:29 +0000</pubDate><description>&lt;p&gt;&lt;img src="https://www.fide.com/img/g5.jpg" /&gt;Javokhir Sindarov took the first decisive game.&lt;/p&gt;</description></item>
<item><title>Not https</title><link>http://example.com/x</link></item>
</channel></rss>"""

BOMB = b"""<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]><rss><channel><item><title>&lol2;</title></item></channel></rss>"""


def test_parse_strips_markup_and_skips_insecure_links():
    items = news.parse("fide", RSS)
    assert len(items) == 1
    i = items[0]
    assert i.title == "Game 5: Sindarov strikes first" and i.excerpt.startswith("Javokhir")
    assert i.published.year == 2026 and i.source_name == "FIDE"
    assert i.image == "https://www.fide.com/img/g5.jpg"


def test_entity_expansion_is_refused():
    with pytest.raises(Exception):
        news.parse("fide", BOMB)


@aio
async def test_failed_source_keeps_last_copy(monkeypatch, client):
    news._cache.clear()
    monkeypatch.setattr(news, "_download", lambda url: RSS)
    first = await news.latest(5)
    assert len(first) == 2  # one item from each source

    def boom(url):
        raise OSError("down")

    monkeypatch.setattr(news, "_download", boom)
    monkeypatch.setattr(news, "CACHE_SECONDS", 0)
    assert len(await news.latest(5)) == 2
    r = await client.get("/api/news", params={"limit": 3})
    assert r.status_code == 200 and r.json()[0]["url"].startswith("https://")
