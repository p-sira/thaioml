"""Verify the indexes SNOMED lookup depends on directly in PostgreSQL."""

from backend.core.db import engine

REQUIRED_INDEXES = {
    "snomed_concepts_pkey": ("snomed_concepts", "btree", "(concept_id)"),
    "snomed_descriptions_pkey": ("snomed_descriptions", "btree", "(id)"),
    "ix_snomed_descriptions_concept_id": (
        "snomed_descriptions",
        "btree",
        "(concept_id)",
    ),
    "trgm_idx_snomed_term": ("snomed_descriptions", "gin", "(term gin_trgm_ops)"),
    "ix_snomed_descriptions_active_lower_term": (
        "snomed_descriptions",
        "btree",
        "(lower(term) text_pattern_ops) WHERE (active IS TRUE)",
    ),
}


def main() -> None:
    with engine.connect() as connection:
        indexes = dict(
            connection.exec_driver_sql("""
                SELECT i.relname, pg_get_indexdef(i.oid)
                FROM pg_index x
                JOIN pg_class t ON t.oid = x.indrelid
                JOIN pg_class i ON i.oid = x.indexrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE n.nspname = 'public'
                  AND t.relname IN ('snomed_concepts', 'snomed_descriptions')
                  AND x.indisvalid AND x.indisready
            """)
            .tuples()
            .all()
        )
        version_is_protected = connection.exec_driver_sql("""
            SELECT relrowsecurity
            FROM pg_class
            WHERE oid = to_regclass('public.alembic_version')
        """).scalar()

    invalid = [
        name
        for name, (table, method, definition) in REQUIRED_INDEXES.items()
        if not indexes.get(name, "")
        .replace("(term)::text", "term")
        .endswith(f"ON public.{table} USING {method} {definition}")
    ]
    if invalid:
        raise SystemExit(
            "Missing, invalid, or altered SNOMED indexes: " + ", ".join(invalid)
        )
    if not version_is_protected:
        raise SystemExit(
            "The public Alembic version table is missing or lacks row-level security."
        )
    print("SNOMED indexes and Alembic version table verified.")


if __name__ == "__main__":
    main()
