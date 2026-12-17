"""Index active SNOMED descriptions for case-insensitive exact and prefix lookup.

Revision ID: d3f622b3d66b
Revises: 56273fa4257b
"""

from alembic import op

revision = "d3f622b3d66b"
down_revision = "56273fa4257b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The index can be built while the existing backend continues to serve.
    # IF NOT EXISTS also permits retry after a successful build followed by
    # a failed ANALYZE or revision stamp. The deploy check rejects invalid indexes.
    with op.get_context().autocommit_block():
        op.execute(
            "CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_snomed_descriptions_active_lower_term "
            "ON public.snomed_descriptions (lower(term) text_pattern_ops) "
            "WHERE active IS TRUE"
        )
    op.execute("ANALYZE public.snomed_descriptions")


def downgrade() -> None:
    op.drop_index(
        "ix_snomed_descriptions_active_lower_term",
        table_name="snomed_descriptions",
        schema="public",
    )
