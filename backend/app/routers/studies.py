"""Study repositories: public and private collections of annotated chess chapters."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

import chess
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from ..deps import CurrentUser, Db, current_user_optional
from ..models import Study, StudyChapter, User
from ..pgn import PgnError, parse_game

router = APIRouter(prefix="/api/studies", tags=["studies"])

START_FEN = chess.STARTING_FEN
VALID_TAGS = {"general", "opening", "endgame", "tactics", "game"}
MAX_STUDIES_PER_USER = 100
MAX_CHAPTERS_PER_STUDY = 64

OptionalUser = Annotated[User | None, Depends(current_user_optional)]


def _preview_fen(pgn_text: str) -> str:
    text = (pgn_text or "").strip()
    if not text:
        return START_FEN
    try:
        game = parse_game(text)
    except PgnError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    board = game.end().board()
    return board.fen()


class StudyChapterOut(BaseModel):
    id: uuid.UUID
    title: str
    pgn: str
    fen: str
    notes: str
    orientation: Literal["white", "black"]
    order_index: int
    created_at: datetime
    updated_at: datetime


class StudySummaryOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str
    visibility: Literal["public", "private"]
    tag: str
    author_name: str
    is_owner: bool
    chapters_count: int
    preview_fen: str
    created_at: datetime
    updated_at: datetime


class StudyDetailOut(StudySummaryOut):
    chapters: list[StudyChapterOut]


class StudyCreateIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=2000)
    visibility: Literal["public", "private"] = "public"
    tag: str = Field(default="general", max_length=32)
    initial_chapter_title: str | None = Field(default=None, max_length=160)
    initial_pgn: str = Field(default="", max_length=50_000)
    initial_notes: str = Field(default="", max_length=10_000)


class StudyUpdateIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    visibility: Literal["public", "private"] | None = None
    tag: str | None = Field(default=None, max_length=32)


class ChapterCreateIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    pgn: str = Field(default="", max_length=50_000)
    notes: str = Field(default="", max_length=10_000)
    orientation: Literal["white", "black"] = "white"


class ChapterUpdateIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    pgn: str | None = Field(default=None, max_length=50_000)
    notes: str | None = Field(default=None, max_length=10_000)
    orientation: Literal["white", "black"] | None = None


def _summary(study: Study, viewer: User | None) -> StudySummaryOut:
    first = study.chapters[0] if study.chapters else None
    return StudySummaryOut(
        id=study.id,
        title=study.title,
        description=study.description,
        visibility="private" if study.visibility == "private" else "public",
        tag=study.tag,
        author_name=study.user.display_name if study.user else "Unknown",
        is_owner=bool(viewer and viewer.id == study.user_id),
        chapters_count=len(study.chapters),
        preview_fen=first.fen if first else START_FEN,
        created_at=study.created_at,
        updated_at=study.updated_at,
    )


def _detail(study: Study, viewer: User | None) -> StudyDetailOut:
    base = _summary(study, viewer).model_dump()
    return StudyDetailOut(
        **base,
        chapters=[
            StudyChapterOut(
                id=c.id,
                title=c.title,
                pgn=c.pgn,
                fen=c.fen,
                notes=c.notes,
                orientation="black" if c.orientation == "black" else "white",
                order_index=c.order_index,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
            for c in study.chapters
        ],
    )


async def _load_study(db: Db, study_id: uuid.UUID) -> Study | None:
    return (
        await db.execute(
            select(Study)
            .options(selectinload(Study.user), selectinload(Study.chapters))
            .where(Study.id == study_id)
        )
    ).scalar_one_or_none()


async def _own_study(db: Db, user: User, study_id: uuid.UUID) -> Study:
    study = await _load_study(db, study_id)
    if study is None or study.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "study-not-found")
    return study


@router.get("", response_model=list[StudySummaryOut])
async def list_studies(
    db: Db,
    viewer: OptionalUser,
    scope: Literal["public", "mine"] = "public",
    q: Annotated[str | None, Query(max_length=100)] = None,
    tag: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=60)] = 30,
):
    stmt = select(Study).options(selectinload(Study.user), selectinload(Study.chapters)).join(User, Study.user_id == User.id)
    if scope == "mine":
        if viewer is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "not-authenticated")
        stmt = stmt.where(Study.user_id == viewer.id)
    else:
        stmt = stmt.where(Study.visibility == "public")

    if tag and tag in VALID_TAGS:
        stmt = stmt.where(Study.tag == tag)

    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(or_(Study.title.ilike(pat), Study.description.ilike(pat), User.display_name.ilike(pat)))

    rows = (await db.execute(stmt.order_by(Study.updated_at.desc()).limit(limit))).scalars().all()
    return [_summary(s, viewer) for s in rows]


@router.post("", response_model=StudyDetailOut, status_code=status.HTTP_201_CREATED)
async def create_study(body: StudyCreateIn, user: CurrentUser, db: Db):
    count = await db.scalar(select(func.count()).select_from(Study).where(Study.user_id == user.id))
    if (count or 0) >= MAX_STUDIES_PER_USER:
        raise HTTPException(status.HTTP_409_CONFLICT, "study-limit-reached")

    tag = body.tag if body.tag in VALID_TAGS else "general"
    fen = _preview_fen(body.initial_pgn)
    now = datetime.now(UTC)
    study = Study(
        user_id=user.id,
        title=body.title.strip(),
        description=body.description.strip(),
        visibility=body.visibility,
        tag=tag,
        created_at=now,
        updated_at=now,
    )
    chapter = StudyChapter(
        study=study,
        title=(body.initial_chapter_title or "Chapter 1").strip(),
        pgn=body.initial_pgn.strip(),
        fen=fen,
        notes=body.initial_notes.strip(),
        orientation="white",
        order_index=0,
        created_at=now,
        updated_at=now,
    )
    db.add(study)
    db.add(chapter)
    await db.commit()
    loaded = await _load_study(db, study.id)
    assert loaded is not None
    return _detail(loaded, user)


@router.get("/{study_id}", response_model=StudyDetailOut)
async def get_study(study_id: uuid.UUID, db: Db, viewer: OptionalUser):
    study = await _load_study(db, study_id)
    if study is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "study-not-found")
    if study.visibility == "private" and (viewer is None or viewer.id != study.user_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "study-not-found")
    return _detail(study, viewer)


@router.patch("/{study_id}", response_model=StudyDetailOut)
async def update_study(study_id: uuid.UUID, body: StudyUpdateIn, user: CurrentUser, db: Db):
    study = await _own_study(db, user, study_id)
    if body.title is not None and body.title.strip():
        study.title = body.title.strip()
    if body.description is not None:
        study.description = body.description.strip()
    if body.visibility is not None:
        study.visibility = body.visibility
    if body.tag is not None and body.tag in VALID_TAGS:
        study.tag = body.tag
    study.updated_at = datetime.now(UTC)
    await db.commit()
    loaded = await _load_study(db, study.id)
    assert loaded is not None
    return _detail(loaded, user)


@router.delete("/{study_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_study(study_id: uuid.UUID, user: CurrentUser, db: Db):
    study = await _own_study(db, user, study_id)
    await db.delete(study)
    await db.commit()


@router.post("/{study_id}/chapters", response_model=StudyChapterOut, status_code=status.HTTP_201_CREATED)
async def create_chapter(study_id: uuid.UUID, body: ChapterCreateIn, user: CurrentUser, db: Db):
    study = await _own_study(db, user, study_id)
    if len(study.chapters) >= MAX_CHAPTERS_PER_STUDY:
        raise HTTPException(status.HTTP_409_CONFLICT, "chapter-limit-reached")
    fen = _preview_fen(body.pgn)
    now = datetime.now(UTC)
    next_order = (max((c.order_index for c in study.chapters), default=-1) + 1)
    ch = StudyChapter(
        study_id=study.id,
        title=body.title.strip(),
        pgn=body.pgn.strip(),
        fen=fen,
        notes=body.notes.strip(),
        orientation=body.orientation,
        order_index=next_order,
        created_at=now,
        updated_at=now,
    )
    study.updated_at = now
    db.add(ch)
    await db.commit()
    return StudyChapterOut(
        id=ch.id,
        title=ch.title,
        pgn=ch.pgn,
        fen=ch.fen,
        notes=ch.notes,
        orientation="black" if ch.orientation == "black" else "white",
        order_index=ch.order_index,
        created_at=ch.created_at,
        updated_at=ch.updated_at,
    )


@router.patch("/{study_id}/chapters/{chapter_id}", response_model=StudyChapterOut)
async def update_chapter(study_id: uuid.UUID, chapter_id: uuid.UUID, body: ChapterUpdateIn, user: CurrentUser, db: Db):
    study = await _own_study(db, user, study_id)
    ch = next((c for c in study.chapters if c.id == chapter_id), None)
    if ch is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "chapter-not-found")
    if body.title is not None and body.title.strip():
        ch.title = body.title.strip()
    if body.pgn is not None:
        ch.pgn = body.pgn.strip()
        ch.fen = _preview_fen(ch.pgn)
    if body.notes is not None:
        ch.notes = body.notes.strip()
    if body.orientation is not None:
        ch.orientation = body.orientation
    now = datetime.now(UTC)
    ch.updated_at = now
    study.updated_at = now
    await db.commit()
    return StudyChapterOut(
        id=ch.id,
        title=ch.title,
        pgn=ch.pgn,
        fen=ch.fen,
        notes=ch.notes,
        orientation="black" if ch.orientation == "black" else "white",
        order_index=ch.order_index,
        created_at=ch.created_at,
        updated_at=ch.updated_at,
    )


@router.delete("/{study_id}/chapters/{chapter_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chapter(study_id: uuid.UUID, chapter_id: uuid.UUID, user: CurrentUser, db: Db):
    study = await _own_study(db, user, study_id)
    ch = next((c for c in study.chapters if c.id == chapter_id), None)
    if ch is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "chapter-not-found")
    await db.delete(ch)
    study.updated_at = datetime.now(UTC)
    await db.commit()
