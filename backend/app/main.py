from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .config import get_settings
from .db import engine
from .routers import auth, dashboard, explanations, games, news, openings, play, progames, puzzles

app = FastAPI(title="EveryChess API", version="0.2.0", docs_url="/api/docs", openapi_url="/api/openapi.json")

settings = get_settings()
if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
    )


@app.middleware("http")
async def json_only_writes(request: Request, call_next):
    """Cross-site forms cannot send JSON without a preflight, so requiring it blocks CSRF on cookie auth."""
    if request.method in ("POST", "PATCH", "PUT", "DELETE"):
        ctype = request.headers.get("content-type", "")
        has_body = request.headers.get("content-length", "0") not in ("", "0")
        if has_body and not ctype.startswith("application/json"):
            return JSONResponse({"detail": "json-required"}, status_code=415)
        if not has_body and request.headers.get("x-requested-with") != "everychess":
            return JSONResponse({"detail": "header-required"}, status_code=403)
    return await call_next(request)


app.include_router(auth.router)
app.include_router(games.router)
app.include_router(explanations.router)
app.include_router(openings.router)
app.include_router(puzzles.router)
app.include_router(progames.router)
app.include_router(dashboard.router)
app.include_router(news.router)
app.include_router(play.router)


@app.get("/api/health")
async def health():
    async with engine.connect() as conn:
        await conn.execute(text("select 1"))
    return {"status": "ok"}
