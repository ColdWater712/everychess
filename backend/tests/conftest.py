import os

# Point the app at a separate test database before it is imported
os.environ.setdefault("EC_DATABASE_URL", "postgresql+asyncpg://everychess:everychess@localhost:5432/everychess_test")
os.environ["EC_DAILY_ANALYSIS_QUOTA"] = "2"
os.environ["EC_WRITE_RATE_PER_MINUTE"] = "100000"

import asyncpg  # noqa: E402
import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.routers import auth as auth_router  # noqa: E402
from app.security import RateLimiter  # noqa: E402


@pytest_asyncio.fixture(scope="session", loop_scope="session", autouse=True)
async def database():
    conn = await asyncpg.connect("postgresql://everychess:everychess@localhost:5432/everychess")
    exists = await conn.fetchval("select 1 from pg_database where datname = 'everychess_test'")
    if not exists:
        await conn.execute("create database everychess_test")
    await conn.close()
    async with engine.begin() as c:
        await c.run_sync(Base.metadata.drop_all)
        await c.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


@pytest.fixture(autouse=True)
def fresh_limiter():
    auth_router._limiter = RateLimiter(limit=10, window_s=600)
    auth_router._account_limiter = RateLimiter(limit=10, window_s=900)


HEADERS = {"x-requested-with": "everychess"}


@pytest_asyncio.fixture(loop_scope="session")
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=HEADERS) as c:
        yield c


_n = 0


@pytest_asyncio.fixture(loop_scope="session")
async def user(client):
    """A registered, signed-in user; the client carries its cookie."""
    global _n
    _n += 1
    email = f"player{_n}@example.com"
    r = await client.post(
        "/api/auth/register", json={"email": email, "password": "correct horse 1", "display_name": f"Player {_n}"}
    )
    assert r.status_code == 201, r.text
    return {"email": email, "password": "correct horse 1", **r.json()}
