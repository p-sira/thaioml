import re
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from backend.models.snomed import SnomedConcept, SnomedDescription
from backend.services.snomed import (
    FSN_TYPE_ID,
    SnomedCandidate,
    _search_snomed_term,
    lookup_snomed_ids,
    search_snomed_picker,
    suggest_snomed_term,
)


@pytest.fixture
def terminology():
    # Use the actual SQLAlchemy joins and filters on a disposable local database.
    engine = create_engine("sqlite://")

    @event.listens_for(engine, "connect")
    def functions(connection, _record):
        connection.create_function(
            "regexp_replace",
            3,
            lambda value, pattern, replacement: re.sub(pattern, replacement, value),
        )

    SnomedConcept.__table__.create(engine)
    SnomedDescription.__table__.create(engine)
    with Session(engine) as session:
        session.add_all(
            SnomedConcept(concept_id=id, active=active)
            for id, active in [
                (1, True),
                (2, True),
                (3, False),
                (4, True),
                (5, True),
                (6, True),
                (7, True),
                (123456789012345678, True),
            ]
        )
        rows = [
            (1, "DM", True, False),
            (1, "dm", True, False),
            (1, "Diabetes mellitus (disorder)", True, True),
            (2, "DM", True, False),
            (2, "Dermatomyositis (disorder)", True, True),
            (3, "DM", True, False),
            (3, "Retired (disorder)", True, True),
            (4, "DM", True, False),
            (4, "Inactive FSN (disorder)", False, True),
            (5, "DM", False, False),
            (5, "Inactive synonym (disorder)", True, True),
            (6, "DM (not a tag) extra (disorder)", True, True),
            (7, "D_M (disorder)", True, True),
            (123456789012345678, "Exact concept (disorder)", True, True),
            (2, "123456789012345678", True, False),
            (2, "12345678901234567", True, False),
        ]
        session.add_all(
            SnomedDescription(
                id=index,
                concept_id=concept_id,
                term=term,
                active=active,
                type_id=FSN_TYPE_ID if fsn else 900000000000013009,
            )
            for index, (concept_id, term, active, fsn) in enumerate(rows, 1)
        )
        session.commit()
        yield session
    engine.dispose()


def test_exact_search_returns_distinct_active_concepts_with_active_fsn(terminology):
    assert _search_snomed_term("DM", terminology) == [
        SnomedCandidate("1", "Diabetes mellitus", "Diabetes mellitus (disorder)"),
        SnomedCandidate("2", "Dermatomyositis", "Dermatomyositis (disorder)"),
    ]


def test_exact_search_supports_full_and_stripped_fsn_and_literal_metacharacters(
    terminology,
):
    candidate = SnomedCandidate(
        "1", "Diabetes mellitus", "Diabetes mellitus (disorder)"
    )
    assert _search_snomed_term("diabetes mellitus", terminology) == [candidate]
    assert _search_snomed_term("Diabetes mellitus (disorder)", terminology) == [
        candidate
    ]
    assert _search_snomed_term("D_M", terminology) == [
        SnomedCandidate("7", "D_M", "D_M (disorder)")
    ]
    assert not _search_snomed_term("D%", terminology)


def test_picker_prefers_exact_then_literal_prefix_without_translation(terminology):
    with patch("backend.services.snomed._terminology_model") as model:
        assert [result.id for result in search_snomed_picker("DM", terminology)] == [
            "1",
            "2",
        ]
        assert [result.id for result in search_snomed_picker("Diab", terminology)] == [
            "1"
        ]
        assert not _search_snomed_term("DM%", terminology, "prefix")
    model.assert_not_called()


def test_picker_matches_exact_active_concept_id_with_active_fsn(terminology):
    assert search_snomed_picker(" 123456789012345678 ", terminology) == [
        SnomedCandidate(
            "123456789012345678", "Exact concept", "Exact concept (disorder)"
        )
    ]
    for query in (
        "12345678901234567",  # A numeric synonym is not an ID match.
        "3",  # Inactive concept.
        "4",  # Inactive FSN.
        "9223372036854775808",  # Outside the database ID range.
    ):
        assert search_snomed_picker(query, terminology) == []


def test_direct_ambiguous_search_does_not_use_llm(terminology):
    with patch("backend.services.snomed._terminology_model") as model:
        candidates, match_type = suggest_snomed_term("DM", terminology)
    assert [candidate.id for candidate in candidates] == ["1", "2"]
    assert match_type == "direct"
    model.assert_not_called()


def test_lookup_multiple_ids_returns_only_exact_active_concepts(terminology):
    ids = ["1", "3", "4", "12345678901234567", "123456789012345678", "1"]
    assert [candidate.id for candidate in lookup_snomed_ids(ids, terminology)] == [
        "1",
        "123456789012345678",
    ]


def test_translation_preserves_multiple_meanings_and_prefers_exact_lookup():
    first = SnomedCandidate("1", "Diabetes mellitus", "Diabetes mellitus (disorder)")
    second = SnomedCandidate("2", "Dermatomyositis", "Dermatomyositis (disorder)")
    with (
        patch("backend.services.snomed.settings") as settings,
        patch("backend.services.snomed._terminology_model") as model,
        patch("backend.services.snomed._search_snomed_term") as search,
    ):
        settings.openrouter_api_key_lookup = "test"
        model.return_value.invoke.return_value = SimpleNamespace(
            content="<term>Diabetes mellitus</term><term>Dermatomyositis</term>"
        )
        search.side_effect = [[], [first], [first, second]]
        candidates, match_type = suggest_snomed_term("translated DM", MagicMock())
    assert candidates == [first, second]
    assert match_type == "llm"
    assert [call.args[0] for call in search.call_args_list] == [
        "translated DM",
        "Diabetes mellitus",
        "Dermatomyositis",
    ]
