import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

Level = Literal["beginner", "advanced", "master"]
Lang = Literal["id", "en"]


# Lichess and Chess.com usernames: letters, digits, underscore and hyphen (spaces around are trimmed later)
ACCOUNT_NAME = r"^\s*[A-Za-z0-9_-]*\s*$"


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=200)
    display_name: str = Field(min_length=1, max_length=60)
    level: Level = "advanced"
    lang: Lang = "id"
    lichess_username: str | None = Field(default=None, max_length=40, pattern=ACCOUNT_NAME)
    chesscom_username: str | None = Field(default=None, max_length=40, pattern=ACCOUNT_NAME)

    @field_validator("display_name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("empty")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class ProfileIn(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=60)
    level: Level | None = None
    lang: Lang | None = None
    lichess_username: str | None = Field(default=None, max_length=40, pattern=ACCOUNT_NAME)
    chesscom_username: str | None = Field(default=None, max_length=40, pattern=ACCOUNT_NAME)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    display_name: str
    level: str
    lang: str
    lichess_username: str | None
    chesscom_username: str | None
    puzzle_rating: int
    avatar_url: str | None = None
    created_at: datetime | None = None


class GameIn(BaseModel):
    pgn: str = Field(min_length=1)
    title: str | None = Field(default=None, max_length=200)
    source: Literal["manual", "pgn", "lichess", "chesscom"] = "manual"


class GameUpdate(BaseModel):
    pgn: str | None = None
    title: str | None = Field(default=None, max_length=200)


class AnalysisSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: str
    progress: int
    total: int
    depth: int
    created_at: datetime


class GameOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    white: str | None
    black: str | None
    result: str | None
    ply_count: int
    source: str
    created_at: datetime
    updated_at: datetime
    latest_analysis: AnalysisSummary | None = None


class GameDetail(GameOut):
    pgn: str


class MoveEvalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ply: int
    fen: str
    move_uci: str | None
    score_type: str
    score_value: int
    best_uci: str | None
    pv: list[str]
    depth: int
    classification: str | None
    loss: float | None
    accuracy: float | None


class AnalysisOut(AnalysisSummary):
    game_id: uuid.UUID
    engine_version: str | None
    error: str | None
    evals: list[MoveEvalOut] = []


class AnalysisIn(BaseModel):
    depth: int | None = Field(default=None, ge=8, le=24)
