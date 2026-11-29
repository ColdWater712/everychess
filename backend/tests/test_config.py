from urllib.parse import parse_qs, urlsplit

from app.config import is_pooled, normalize_database_url


def q(url: str) -> dict:
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def test_neon_direct_url():
    url = normalize_database_url(
        "postgresql://alex:AbC123@ep-cool-darkness-a1b2c3d4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    assert url.startswith("postgresql+asyncpg://alex:AbC123@ep-cool-darkness-a1b2c3d4.ap-southeast-1.aws.neon.tech/neondb")
    assert q(url) == {"ssl": "require"}


def test_neon_pooled_url():
    raw = "postgresql://alex:AbC123@ep-cool-darkness-a1b2c3d4-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
    assert is_pooled(raw)
    assert q(normalize_database_url(raw)) == {"ssl": "require", "prepared_statement_cache_size": "0"}


def test_local_url_unchanged():
    url = "postgresql+asyncpg://everychess:everychess@localhost:5432/everychess"
    assert normalize_database_url(url) == url
    assert not is_pooled(url)


def test_postgres_scheme_and_encoded_password():
    url = normalize_database_url("postgres://u:p%40ss@host/db")
    assert url == "postgresql+asyncpg://u:p%40ss@host/db"
