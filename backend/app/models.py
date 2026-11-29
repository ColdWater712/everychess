import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def _uuid() -> uuid.UUID:
    return uuid.uuid4()


def _now() -> datetime:
    return datetime.now(UTC)


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(60))
    level: Mapped[str] = mapped_column(String(16), default="advanced")
    lang: Mapped[str] = mapped_column(String(4), default="id")
    lichess_username: Mapped[str | None] = mapped_column(String(40))
    chesscom_username: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())

    games: Mapped[list["UserGame"]] = relationship(back_populates="user", cascade="all, delete-orphan", passive_deletes=True)


class Session(Base):
    __tablename__ = "sessions"

    # SHA-256 of the cookie value; the raw token never touches the database.
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class UserGame(Base):
    __tablename__ = "user_games"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    pgn: Mapped[str] = mapped_column(Text)
    white: Mapped[str | None] = mapped_column(String(100))
    black: Mapped[str | None] = mapped_column(String(100))
    result: Mapped[str | None] = mapped_column(String(10))
    ply_count: Mapped[int] = mapped_column(Integer, default=0)
    source: Mapped[str] = mapped_column(String(20), default="manual")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())

    user: Mapped[User] = relationship(back_populates="games")
    analyses: Mapped[list["Analysis"]] = relationship(back_populates="game", cascade="all, delete-orphan", passive_deletes=True)


class Analysis(Base):
    """A whole-game analysis job. The worker picks queued rows with SKIP LOCKED."""

    __tablename__ = "analyses"
    __table_args__ = (Index("ix_analyses_status_created", "status", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    game_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_games.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="queued")  # queued | running | done | failed
    engine_version: Mapped[str | None] = mapped_column(String(60))
    depth: Mapped[int] = mapped_column(Integer)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    game: Mapped[UserGame] = relationship(back_populates="analyses")
    evals: Mapped[list["MoveEval"]] = relationship(
        back_populates="analysis", cascade="all, delete-orphan", passive_deletes=True, order_by="MoveEval.ply"
    )


class MoveEval(Base):
    """Evaluation of the main-line position at a ply; ply 0 is the start position."""

    __tablename__ = "move_evals"

    analysis_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("analyses.id", ondelete="CASCADE"), primary_key=True)
    ply: Mapped[int] = mapped_column(Integer, primary_key=True)
    fen: Mapped[str] = mapped_column(String(100))
    move_uci: Mapped[str | None] = mapped_column(String(5))
    score_type: Mapped[str] = mapped_column(String(4))  # cp | mate, from White's point of view
    score_value: Mapped[int] = mapped_column(Integer)
    best_uci: Mapped[str | None] = mapped_column(String(5))
    pv: Mapped[list[str]] = mapped_column(JSON, default=list)
    depth: Mapped[int] = mapped_column(Integer, default=0)
    classification: Mapped[str | None] = mapped_column(String(12))
    loss: Mapped[float | None]
    accuracy: Mapped[float | None]
    # Extracted facts for the stage-3 explainer (motifs, material, threats); empty for now.
    facts: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)

    analysis: Mapped[Analysis] = relationship(back_populates="evals")


class Explanation(Base):
    """Cached explanation, shared by everyone who asks about the same move at the same level and language."""

    __tablename__ = "explanations"

    cache_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    fen: Mapped[str] = mapped_column(String(100))
    move_uci: Mapped[str] = mapped_column(String(5))
    lang: Mapped[str] = mapped_column(String(4))
    level: Mapped[str] = mapped_column(String(16))
    summary: Mapped[str] = mapped_column(Text)
    explanation: Mapped[str] = mapped_column(Text)
    better_move: Mapped[str | None] = mapped_column(String(12))
    lesson: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(10))  # ai | template
    model: Mapped[str | None] = mapped_column(String(60))
    prompt_version: Mapped[str] = mapped_column(String(10))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now(), index=True)


class Feedback(Base):
    __tablename__ = "explanation_feedback"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    cache_key: Mapped[str] = mapped_column(ForeignKey("explanations.cache_key", ondelete="CASCADE"), primary_key=True)
    value: Mapped[int] = mapped_column(Integer)  # 1 helpful, -1 wrong or unclear
    note: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
