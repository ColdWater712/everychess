import pytest

from app import linked
from app.routers import auth as auth_router
from app.security import RateLimiter

aio = pytest.mark.asyncio(loop_scope="session")


@aio
async def test_api_sends_security_headers(client):
    r = await client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["referrer-policy"] == "strict-origin-when-cross-origin"


@aio
async def test_failed_sign_ins_throttle_guessing_but_never_lock_the_owner(client, user):
    auth_router._limiter = RateLimiter(limit=1000, window_s=600)  # the per-IP limit is not what is tested here
    auth_router._account_limiter = RateLimiter(limit=3, window_s=900)
    for i in range(3):
        r = await client.post("/api/auth/login", json={"email": user["email"], "password": "wrong password"}, headers={"x-forwarded-for": f"10.0.0.{i}"})
        assert r.status_code == 401
    # A further WRONG guess is throttled across IPs, so credential-stuffing cannot continue
    r = await client.post("/api/auth/login", json={"email": user["email"], "password": "still wrong"}, headers={"x-forwarded-for": "10.0.0.98"})
    assert r.status_code == 429
    # ...but the real owner's correct password still succeeds: a wrong-password flood on a known
    # email must never lock the owner out (no account-lockout DoS), and a genuine sign-in clears the count
    r = await client.post("/api/auth/login", json={"email": user["email"], "password": user["password"]}, headers={"x-forwarded-for": "10.0.0.99"})
    assert r.status_code == 200
    r = await client.post("/api/auth/login", json={"email": user["email"], "password": "wrong again"}, headers={"x-forwarded-for": "10.0.0.100"})
    assert r.status_code == 401


@aio
async def test_linked_usernames_only_take_name_characters(client, user, monkeypatch):
    async def offline(site, name, n):
        return []

    monkeypatch.setattr(linked, "fetch_pgns", offline)  # saving a name starts an import; keep it off the network
    assert (await client.patch("/api/auth/me", json={"lichess_username": "../../admin?x=1"})).status_code == 422
    r = await client.patch("/api/auth/me", json={"chesscom_username": " magnus_C-1 "})
    assert r.status_code == 200 and r.json()["chesscom_username"] == "magnus_C-1"
