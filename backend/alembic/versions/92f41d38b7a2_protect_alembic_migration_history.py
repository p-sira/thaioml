"""protect alembic migration history

Revision ID: 92f41d38b7a2
Revises: d3f622b3d66b
Create Date: 2026-12-17 18:36:22.898108

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "92f41d38b7a2"
down_revision: str | Sequence[str] | None = "d3f622b3d66b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE public.alembic_version ENABLE ROW LEVEL SECURITY")
    op.execute(
        "REVOKE ALL PRIVILEGES ON TABLE public.alembic_version FROM PUBLIC, anon, authenticated"
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Keep migration history private when rolling back application schema changes.
    return
