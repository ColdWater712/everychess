from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel

from ..news import latest

router = APIRouter(prefix="/api/news", tags=["news"])


class NewsOut(BaseModel):
    source: str
    source_name: str
    title: str
    url: str
    published: datetime | None
    excerpt: str
    image: str | None = None


@router.get("", response_model=list[NewsOut])
async def news(response: Response, limit: Annotated[int, Query(ge=1, le=30)] = 8):
    """Latest headlines from ChessBase and FIDE, newest first."""
    response.headers["Cache-Control"] = "public, max-age=600"
    return [NewsOut(**i.__dict__) for i in await latest(limit)]
