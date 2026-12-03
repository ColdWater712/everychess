from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(url: str) -> str:
    """Accepts the plain URL a host such as Neon hands out and makes it work with asyncpg.

    `postgresql://u:p@host/db?sslmode=require&channel_binding=require` becomes
    `postgresql+asyncpg://u:p@host/db?ssl=require`: asyncpg does not know libpq's
    `sslmode` and `channel_binding`, it takes `ssl` instead.
    """
    parts = urlsplit(url.strip())
    scheme = parts.scheme
    if scheme in ("postgres", "postgresql", "postgresql+psycopg", "postgresql+psycopg2"):
        scheme = "postgresql+asyncpg"
    query = dict(parse_qsl(parts.query))
    sslmode = query.pop("sslmode", None)
    query.pop("channel_binding", None)
    if sslmode and sslmode != "disable" and "ssl" not in query:
        query["ssl"] = "require" if sslmode in ("require", "prefer", "allow") else sslmode
    if is_pooled(url):
        # PgBouncer in transaction mode cannot keep prepared statements between transactions
        query.setdefault("prepared_statement_cache_size", "0")
    return urlunsplit((scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def is_pooled(url: str) -> bool:
    return "-pooler." in (urlsplit(url).hostname or "")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="EC_", extra="ignore")

    database_url: str = "postgresql+asyncpg://everychess:everychess@localhost:5432/everychess"
    # Set to true when the site is served over HTTPS, so the session cookie is Secure.
    cookie_secure: bool = False
    session_days: int = 30
    stockfish_path: str = "stockfish"
    analysis_depth: int = 18
    analysis_threads: int = 1
    analysis_hash_mb: int = 64
    daily_analysis_quota: int = 30
    max_games_per_user: int = 500
    write_rate_per_minute: int = 120
    # Linked Lichess and Chess.com accounts: recent games imported per site, and the depth they are analysed at.
    linked_games: int = 10
    linked_depth: int = 14
    max_pgn_chars: int = 100_000
    # Explanations (stage 3). Without a key, the API answers with template explanations.
    # auto: Gemini when its key is set, else Claude when its key is set, else templates.
    explainer_provider: str = "auto"  # auto | gemini | claude | template
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.6-flash"
    gemini_thinking: str = "low"  # minimal | low | medium | high
    anthropic_api_key: str | None = None
    explainer_model: str = "claude-opus-5-5"
    explainer_effort: str = "medium"
    daily_explanation_quota: int = 100
    # Depth of the extra search for what the opponent threatened, run for weak moves only
    threat_depth: int = 12
    # Origins allowed to call the API directly (the Next.js proxy is same-origin and needs none).
    cors_origins: list[str] = []
    # Run the Stockfish analysis worker inside the API process (wakes on demand, zero idle DB queries).
    # Useful for single-container free tiers (e.g. Render Free + Neon Free auto-suspend).
    embedded_worker: bool = False
    # Import the last N complete months of Lichess broadcasts (OTB, CC BY-SA) once, in the
    # background, so latest games and novelties are filled. 0 turns it off.
    broadcast_months: int = 6

    @field_validator("database_url")
    @classmethod
    def _normalize(cls, v: str) -> str:
        return normalize_database_url(v)


@lru_cache
def get_settings() -> Settings:
    return Settings()
