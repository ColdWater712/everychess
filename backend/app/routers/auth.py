from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from ..config import get_settings
from ..deps import COOKIE_NAME, CurrentUser, Db, client_ip
from ..linked import schedule_sync
from ..models import Session, User
from ..schemas import LoginIn, ProfileIn, RegisterIn, UserOut
from ..security import RateLimiter, hash_password, hash_token, new_session_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

# 10 attempts per IP per 10 minutes for login and register together
_limiter = RateLimiter(limit=10, window_s=600)
# And 10 FAILED sign-ins per account per 15 minutes, across IPs. It only ever rejects wrong
# passwords: a correct password always succeeds and clears the count, so a wrong-password flood
# on a known email cannot lock the real owner out (avoids an account-lockout DoS).
_account_limiter = RateLimiter(limit=10, window_s=900)


def _limit(request: Request) -> None:
    if not _limiter.allow(client_ip(request)):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "too-many-attempts")


async def _start_session(db: Db, response: Response, user: User) -> None:
    s = get_settings()
    token, token_hash = new_session_token()
    expires = datetime.now(UTC) + timedelta(days=s.session_days)
    db.add(Session(token_hash=token_hash, user_id=user.id, expires_at=expires))
    await db.commit()
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=s.session_days * 86400,
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterIn, request: Request, response: Response, db: Db):
    _limit(request)
    user = User(
        email=body.email.lower(),
        password_hash=hash_password(body.password),
        display_name=body.display_name,
        level=body.level,
        lang=body.lang,
        lichess_username=(body.lichess_username or "").strip() or None,
        chesscom_username=(body.chesscom_username or "").strip() or None,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "email-taken") from None
    await _start_session(db, response, user)
    schedule_sync(user, force=True)
    return user


@router.post("/login", response_model=UserOut)
async def login(body: LoginIn, request: Request, response: Response, db: Db):
    _limit(request)
    email = body.email.lower()
    user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if not verify_password(user.password_hash if user else None, body.password) or user is None:
        over = not _account_limiter.allow(email)  # counts this failure
        # The right password always wins (below), so a wrong-password flood on
        # someone's email slows a guesser but never locks the real owner out.
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS if over else status.HTTP_401_UNAUTHORIZED,
            "too-many-attempts" if over else "bad-credentials",
        )
    _account_limiter.reset(email)  # genuine sign-in clears accumulated failures
    # Drop this user's expired sessions while we are here
    await db.execute(delete(Session).where(Session.user_id == user.id, Session.expires_at < datetime.now(UTC)))
    await _start_session(db, response, user)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response, db: Db, ec_session: Annotated[str | None, Cookie()] = None):
    if ec_session:
        await db.execute(delete(Session).where(Session.token_hash == hash_token(ec_session)))
        await db.commit()
    response.delete_cookie(COOKIE_NAME, path="/")


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser):
    return user


@router.patch("/me", response_model=UserOut)
async def update_me(body: ProfileIn, user: CurrentUser, db: Db):
    before = (user.lichess_username, user.chesscom_username)
    for field, value in body.model_dump(exclude_unset=True).items():
        if isinstance(value, str):
            value = value.strip() or None
        if field == "display_name" and not value:
            continue
        setattr(user, field, value)
    db.add(user)
    await db.commit()
    if (user.lichess_username, user.chesscom_username) != before:
        schedule_sync(user, force=True)  # a newly linked account starts importing straight away
    return user


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_me(response: Response, user: CurrentUser, db: Db):
    """Deletes the account with every saved game and analysis."""
    await db.delete(user)
    await db.commit()
    response.delete_cookie(COOKIE_NAME, path="/")
