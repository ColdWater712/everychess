"""mark analyses queued automatically for linked-account games

Revision ID: e5b2c9f04a17
Revises: d81f0b6a2c55
Create Date: 2026-12-04 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e5b2c9f04a17"
down_revision: Union[str, Sequence[str], None] = "d81f0b6a2c55"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("analyses", sa.Column("auto", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("analyses", "auto")
