import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, String, Text, false, func
from sqlalchemy.dialects.postgresql import ARRAY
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
    puzzle_rating: Mapped[int] = mapped_column(Integer, default=1500, server_default="1500")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    # Profile photo, already cropped and resized in the browser. Loaded only when served.
    avatar: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    avatar_type: Mapped[str | None] = mapped_column(String(16))
    avatar_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def avatar_url(self) -> str | None:
        return f"/api/users/{self.id}/avatar?v={int(self.avatar_at.timestamp())}" if self.avatar_at else None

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
    # Queued by the linked-account import rather than by the player; it does not use their daily quota.
    auto: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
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


class Puzzle(Base):
    """A puzzle from the Lichess puzzle database (CC0). `moves`: UCI, the first is the opponent's move."""

    __tablename__ = "puzzles"

    id: Mapped[str] = mapped_column(String(8), primary_key=True)
    fen: Mapped[str] = mapped_column(String(100))
    moves: Mapped[str] = mapped_column(String(200))
    rating: Mapped[int] = mapped_column(Integer)
    rating_deviation: Mapped[int] = mapped_column(Integer)
    popularity: Mapped[int] = mapped_column(Integer)
    plays: Mapped[int] = mapped_column(Integer)
    themes: Mapped[list[str]] = mapped_column(ARRAY(String(40)))
    opening: Mapped[str | None] = mapped_column(String(120))
    game_url: Mapped[str | None] = mapped_column(String(80))
    # Uniform random number for cheap random picks within a rating band
    rnd: Mapped[float] = mapped_column(Float)

    __table_args__ = (
        Index("ix_puzzles_rating_rnd", "rating", "rnd"),
        Index("ix_puzzles_themes", "themes", postgresql_using="gin"),
    )


class PuzzleAttempt(Base):
    __tablename__ = "puzzle_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    puzzle_id: Mapped[str] = mapped_column(ForeignKey("puzzles.id", ondelete="CASCADE"))
    solved: Mapped[bool] = mapped_column(Boolean)
    rating_before: Mapped[int] = mapped_column(Integer)
    rating_after: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())


class ProGame(Base):
    """An over-the-board game between professional players, imported from PGN files."""

    __tablename__ = "pro_games"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # SHA-1 of players, date and moves, so the same game from two sources is stored once
    hash: Mapped[str] = mapped_column(String(40), unique=True)
    white: Mapped[str] = mapped_column(String(80))
    black: Mapped[str] = mapped_column(String(80))
    white_elo: Mapped[int | None] = mapped_column(Integer)
    black_elo: Mapped[int | None] = mapped_column(Integer)
    white_title: Mapped[str | None] = mapped_column(String(4))
    black_title: Mapped[str | None] = mapped_column(String(4))
    event: Mapped[str] = mapped_column(String(120))
    site: Mapped[str] = mapped_column(String(120))
    date: Mapped[str] = mapped_column(String(10))
    year: Mapped[int | None] = mapped_column(Integer, index=True)
    round: Mapped[str] = mapped_column(String(20))
    result: Mapped[str] = mapped_column(String(7))
    eco: Mapped[str | None] = mapped_column(String(3))
    opening_slug: Mapped[str | None] = mapped_column(String(120), index=True)
    ply_count: Mapped[int] = mapped_column(Integer)
    # First ply that played a new move in a position already in the database, at import time
    novelty_ply: Mapped[int | None] = mapped_column(Integer, index=True)
    moves: Mapped[str] = mapped_column(Text)  # SAN, space separated
    source: Mapped[str] = mapped_column(String(60))

    __table_args__ = (
        Index("ix_pro_games_white_lower", func.lower(white)),
        Index("ix_pro_games_black_lower", func.lower(black)),
    )


class ExplorerMove(Base):
    """How often each move was played from a position in the professional games, and how it scored."""

    __tablename__ = "explorer_moves"

    key: Mapped[int] = mapped_column(BigInteger, primary_key=True)  # Polyglot hash of the position, signed
    move: Mapped[str] = mapped_column(String(5), primary_key=True)  # UCI
    white: Mapped[int] = mapped_column(Integer, default=0)
    draws: Mapped[int] = mapped_column(Integer, default=0)
    black: Mapped[int] = mapped_column(Integer, default=0)


class PlayRating(Base):
    """A player's rating for online games in one category (bullet, blitz, rapid, classical)."""

    __tablename__ = "play_ratings"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    category: Mapped[str] = mapped_column(String(10), primary_key=True)
    rating: Mapped[int] = mapped_column(Integer, default=1500)
    games: Mapped[int] = mapped_column(Integer, default=0)


class Seek(Base):
    """A player waiting for an opponent at one time control."""

    __tablename__ = "seeks"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    base_seconds: Mapped[int] = mapped_column(Integer)
    increment: Mapped[int] = mapped_column(Integer)
    category: Mapped[str] = mapped_column(String(10))
    rating: Mapped[int] = mapped_column(Integer)
    rating_range: Mapped[int | None] = mapped_column(Integer)  # None: any opponent
    game_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("online_games.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())

    __table_args__ = (Index("ix_seeks_open", "base_seconds", "increment", "created_at", postgresql_where="game_id IS NULL"),)


class OnlineGame(Base):
    """A game between two signed-in players. The server keeps the clocks."""

    __tablename__ = "online_games"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    white_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    black_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    white_rating: Mapped[int] = mapped_column(Integer)
    black_rating: Mapped[int] = mapped_column(Integer)
    base_seconds: Mapped[int] = mapped_column(Integer)
    increment: Mapped[int] = mapped_column(Integer)
    category: Mapped[str] = mapped_column(String(10))
    rated: Mapped[bool] = mapped_column(Boolean, default=True)
    moves: Mapped[str] = mapped_column(Text, default="")  # UCI, space separated
    fen: Mapped[str] = mapped_column(String(100))
    white_ms: Mapped[int] = mapped_column(BigInteger)
    black_ms: Mapped[int] = mapped_column(BigInteger)
    turn_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    status: Mapped[str] = mapped_column(String(10), default="active")  # active | finished | aborted
    result: Mapped[str | None] = mapped_column(String(7))
    reason: Mapped[str | None] = mapped_column(String(20))
    draw_offer: Mapped[str | None] = mapped_column(String(5))  # white | black
    white_delta: Mapped[int | None] = mapped_column(Integer)
    black_delta: Mapped[int | None] = mapped_column(Integer)
    version: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now(), index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Study(Base):
    """A user-created chess study repository (public or private) containing ordered chapters."""

    __tablename__ = "studies"
    __table_args__ = (Index("ix_studies_visibility_updated", "visibility", "updated_at"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    visibility: Mapped[str] = mapped_column(String(10), default="public", server_default="public")  # public | private
    tag: Mapped[str] = mapped_column(String(32), default="general", server_default="general")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now(), index=True)

    user: Mapped[User] = relationship()
    chapters: Mapped[list["StudyChapter"]] = relationship(
        back_populates="study",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="StudyChapter.order_index, StudyChapter.created_at",
    )


class StudyChapter(Base):
    """A single annotated board/PGN chapter inside a Study."""

    __tablename__ = "study_chapters"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=_uuid)
    study_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    pgn: Mapped[str] = mapped_column(Text, default="", server_default="")
    fen: Mapped[str] = mapped_column(
        String(100),
        default="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        server_default="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    )
    notes: Mapped[str] = mapped_column(Text, default="", server_default="")
    orientation: Mapped[str] = mapped_column(String(5), default="white", server_default="white")  # white | black
    order_index: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())

    study: Mapped[Study] = relationship(back_populates="chapters")


class DataImport(Base):
    """A bulk import that has finished, so the API does not repeat it on the next start."""

    __tablename__ = "data_imports"

    name: Mapped[str] = mapped_column(String(60), primary_key=True)
    games: Mapped[int] = mapped_column(Integer, default=0)
    finished_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
