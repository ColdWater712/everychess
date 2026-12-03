import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .config import get_settings
from .db import engine
from .deps import client_ip
from .security import RateLimiter
from .progames import seed_broadcasts, seed_pro_games_if_empty
from .routers import auth, avatars, dashboard, explanations, games, news, openings, play, progames, puzzles, studies
from .worker import run_embedded_worker


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop = asyncio.Event()
    task: asyncio.Task[None] | None = None
    try:
        await seed_pro_games_if_empty()
    except Exception:
        pass
    if get_settings().embedded_worker:
        task = asyncio.create_task(run_embedded_worker(stop))
    seeding: asyncio.Task[None] | None = None
    if get_settings().broadcast_months > 0:
        seeding = asyncio.create_task(seed_broadcasts(get_settings().broadcast_months))
    try:
        yield
    finally:
        if seeding is not None and not seeding.done():
            seeding.cancel()
        if task is not None:
            stop.set()
            try:
                await asyncio.wait_for(task, timeout=10.0)
            except TimeoutError:
                task.cancel()


settings = get_settings()
# The interactive docs list every route; keep them for local work only. Production runs with secure cookies.
_docs = not settings.cookie_secure

app = FastAPI(
    title="EveryChess API",
    version="0.2.0",
    docs_url="/api/docs" if _docs else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if _docs else None,
    lifespan=lifespan,
)

# Writes per client per minute across the whole API: a ceiling against scripted abuse, far above normal play.
_writes = RateLimiter(limit=settings.write_rate_per_minute, window_s=60)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
}
if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
    )


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    if settings.cookie_secure:
        response.headers.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
    return response


@app.middleware("http")
async def json_only_writes(request: Request, call_next):
    """Cross-site forms cannot send JSON without a preflight, so requiring it blocks CSRF on cookie auth."""
    if request.method in ("POST", "PATCH", "PUT", "DELETE"):
        if not _writes.allow(client_ip(request)):
            return JSONResponse({"detail": "too-many-requests"}, status_code=429)
        ctype = request.headers.get("content-type", "")
        has_body = request.headers.get("content-length", "0") not in ("", "0")
        if has_body and not ctype.startswith("application/json"):
            return JSONResponse({"detail": "json-required"}, status_code=415)
        if not has_body and request.headers.get("x-requested-with") != "everychess":
            return JSONResponse({"detail": "header-required"}, status_code=403)
    return await call_next(request)


app.include_router(auth.router)
app.include_router(avatars.router)
app.include_router(games.router)
app.include_router(explanations.router)
app.include_router(openings.router)
app.include_router(puzzles.router)
app.include_router(progames.router)
app.include_router(dashboard.router)
app.include_router(news.router)
app.include_router(play.router)
app.include_router(studies.router)


@app.get("/api/health")
async def health():
    async with engine.connect() as conn:
        await conn.execute(text("select 1"))
    return {"status": "ok"}
