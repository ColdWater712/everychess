"""Profile photos. The browser crops and resizes the photo (256 px square) before sending it,
so the server only checks that the bytes really are a small PNG, JPEG or WebP image."""

import base64
import binascii
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import CurrentUser, Db
from ..models import User
from ..schemas import UserOut

router = APIRouter(tags=["avatars"])

MAX_BYTES = 300_000


class AvatarIn(BaseModel):
    # Base64, sent as JSON like every other write (the API only accepts JSON bodies, against CSRF)
    data: str = Field(max_length=(MAX_BYTES * 4) // 3 + 8)


def sniff(data: bytes) -> str | None:
    """The image type from its first bytes; the Content-Type header is not trusted."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(data) > 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


@router.put("/api/auth/me/avatar", response_model=UserOut)
async def put_avatar(body: AvatarIn, user: CurrentUser, db: Db):
    try:
        data = base64.b64decode(body.data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "avatar-not-image") from None
    if len(data) > MAX_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "avatar-too-large")
    kind = sniff(data)
    if not kind:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "avatar-not-image")
    user.avatar = data
    user.avatar_type = kind
    user.avatar_at = datetime.now(UTC)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@router.delete("/api/auth/me/avatar", response_model=UserOut)
async def delete_avatar(user: CurrentUser, db: Db):
    user.avatar = None
    user.avatar_type = None
    user.avatar_at = None
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@router.get("/api/users/{user_id}/avatar")
async def get_avatar(user_id: uuid.UUID, db: Db):
    row = (await db.execute(select(User.avatar, User.avatar_type).where(User.id == user_id))).first()
    if not row or not row.avatar or not row.avatar_type:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "no-avatar")
    return Response(
        row.avatar,
        media_type=row.avatar_type,
        headers={
            # The URL carries ?v=<time of upload>, so a new photo gets a new URL
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
