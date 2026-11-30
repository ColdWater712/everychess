"""studies and chapters

Revision ID: c3a7d812e4b1
Revises: 9985a9593d63
Create Date: 2026-12-01 05:16:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "c3a7d812e4b1"
down_revision: Union[str, Sequence[str], None] = "9985a9593d63"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "studies",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("visibility", sa.String(length=10), server_default="public", nullable=False),
        sa.Column("tag", sa.String(length=32), server_default="general", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_studies_updated_at"), "studies", ["updated_at"], unique=False)
    op.create_index(op.f("ix_studies_user_id"), "studies", ["user_id"], unique=False)
    op.create_index("ix_studies_visibility_updated", "studies", ["visibility", "updated_at"], unique=False)

    op.create_table(
        "study_chapters",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("study_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("pgn", sa.Text(), server_default="", nullable=False),
        sa.Column(
            "fen",
            sa.String(length=100),
            server_default="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
            nullable=False,
        ),
        sa.Column("notes", sa.Text(), server_default="", nullable=False),
        sa.Column("orientation", sa.String(length=5), server_default="white", nullable=False),
        sa.Column("order_index", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["study_id"], ["studies.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_study_chapters_study_id"), "study_chapters", ["study_id"], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_study_chapters_study_id"), table_name="study_chapters")
    op.drop_table("study_chapters")
    op.drop_index("ix_studies_visibility_updated", table_name="studies")
    op.drop_index(op.f("ix_studies_user_id"), table_name="studies")
    op.drop_index(op.f("ix_studies_updated_at"), table_name="studies")
    op.drop_table("studies")
