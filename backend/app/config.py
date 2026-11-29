from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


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
    max_pgn_chars: int = 100_000
    # Origins allowed to call the API directly (the Next.js proxy is same-origin and needs none).
    cors_origins: list[str] = []


@lru_cache
def get_settings() -> Settings:
    return Settings()
