from datetime import UTC, datetime
from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import get_db
from .models import Session, User
from .security import hash_token

COOKIE_NAME = "ec_session"

Db = Annotated[AsyncSession, Depends(get_db)]


async def current_user_optional(db: Db, ec_session: Annotated[str | None, Cookie()] = None) -> User | None:
    if not ec_session:
        return None
    row = (
        await db.execute(
            select(User, Session.expires_at)
            .join(Session, Session.user_id == User.id)
            .where(Session.token_hash == hash_token(ec_session))
        )
    ).first()
    if not row or row.expires_at < datetime.now(UTC):
        return None
    return row.User


async def current_user(user: Annotated[User | None, Depends(current_user_optional)]) -> User:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "not-authenticated")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
