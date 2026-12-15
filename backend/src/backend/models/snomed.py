from sqlalchemy import BigInteger, Boolean, Column, Index, Text, func

from backend.core.db import Base


class SnomedConcept(Base):
    __tablename__ = "snomed_concepts"

    concept_id = Column(BigInteger, primary_key=True)
    active = Column(Boolean, nullable=False, default=True)


class SnomedDescription(Base):
    __tablename__ = "snomed_descriptions"

    id = Column(BigInteger, primary_key=True)
    concept_id = Column(BigInteger, nullable=False, index=True)
    term = Column(Text, nullable=False)
    type_id = Column(BigInteger, nullable=False)
    active = Column(Boolean, nullable=False, default=True)

    __table_args__ = (
        Index(
            "ix_snomed_descriptions_active_lower_term",
            func.lower(term).label("lower_term"),
            postgresql_ops={"lower_term": "text_pattern_ops"},
            postgresql_where=active.is_(True),
        ).ddl_if(dialect="postgresql"),
        Index(
            "trgm_idx_snomed_term",
            "term",
            postgresql_ops={"term": "gin_trgm_ops"},
            postgresql_using="gin",
        ),
    )
