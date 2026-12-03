"""data imports and profile photos

Revision ID: d81f0b6a2c55
Revises: c3a7d812e4b1
Create Date: 2026-12-03 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d81f0b6a2c55"
down_revision: Union[str, Sequence[str], None] = "c3a7d812e4b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "data_imports",
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("games", sa.Integer(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("name"),
    )
    op.add_column("users", sa.Column("avatar", sa.LargeBinary(), nullable=True))
    op.add_column("users", sa.Column("avatar_type", sa.String(length=16), nullable=True))
    op.add_column("users", sa.Column("avatar_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "avatar_at")
    op.drop_column("users", "avatar_type")
    op.drop_column("users", "avatar")
    op.drop_table("data_imports")
