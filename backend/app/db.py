from collections.abc import AsyncIterator
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import get_settings, is_pooled


class Base(DeclarativeBase):
    pass


def engine_options(url: str) -> dict:
    if not is_pooled(url):
        return {}
    # Behind PgBouncer: no statement cache, and unique names so pooled server connections never clash
    return {
        "connect_args": {
            "statement_cache_size": 0,
            "prepared_statement_name_func": lambda: f"__asyncpg_{uuid4()}__",
        }
    }


_url = get_settings().database_url
engine = create_async_engine(_url, pool_pre_ping=True, **engine_options(_url))
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
