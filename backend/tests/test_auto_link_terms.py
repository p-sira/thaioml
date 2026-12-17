import json
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from backend.services.snomed import SnomedCandidate, auto_link_terms


def run_extraction(body, terms, lookup=None, **kwargs):
    with (
        patch("backend.services.snomed.settings") as settings,
        patch("backend.services.snomed._terminology_model") as model,
        patch("backend.services.snomed._search_snomed_term") as search,
    ):
        settings.openrouter_api_key_lookup = "test-key"
        settings.openrouter_model_lookup = "test-model"
        model.return_value.invoke.return_value = SimpleNamespace(
            content=json.dumps(terms)
        )
        search.side_effect = lookup or (
            lambda term, db: [SnomedCandidate("123", term, term)]
        )
        result = auto_link_terms(body, MagicMock(), **kwargs)
        prompt = model.return_value.invoke.call_args.args[0]
        assert model.return_value.invoke.call_count == 1
        return result, prompt, search.call_count


def test_full_article_single_pass_preserves_markdown_and_deduplicates_lookup():
    body = "x" * 5000 + "\nDrug **Medicine** `Drug` [Drug](https://example.org)"
    terms = [
        {"original_text": "Drug", "canonical_snomed_term": "Medicine"},
        {"original_text": "Medicine", "canonical_snomed_term": "Medicine"},
    ]
    (returned_body, links), prompt, calls = run_extraction(body, terms)
    assert body in prompt
    assert returned_body == body
    assert links == {"Drug": "123 | Medicine", "Medicine": "123 | Medicine"}
    assert calls == 1


def test_self_links_unknown_and_ambiguous_terms_are_excluded():
    terms = [
        {"original_text": "DM", "canonical_snomed_term": "Diabetes mellitus"},
        {"original_text": "DM", "canonical_snomed_term": "Dermatomyositis"},
        {"original_text": "Self", "canonical_snomed_term": "Self"},
        {"original_text": "Unknown", "canonical_snomed_term": "Unknown"},
    ]
    matches = {
        name: [SnomedCandidate(id, name, name)]
        for name, id in {
            "Diabetes mellitus": "123",
            "Dermatomyositis": "456",
            "Self": "789",
        }.items()
    }
    (body, links), _, _ = run_extraction(
        "DM Self Unknown",
        terms,
        lambda term, db: matches.get(term, []),
        snomed_id="789",
    )
    assert body == "DM Self Unknown"
    assert links == {}


@pytest.mark.parametrize("conflicting", ["Ambiguous", "Unknown", "Self"])
@pytest.mark.parametrize("reverse", [False, True])
def test_conflicting_occurrence_invalidates_otherwise_resolved_phrase(
    conflicting, reverse
):
    terms = [
        {"original_text": "DM", "canonical_snomed_term": "Diabetes mellitus"},
        {"original_text": "DM", "canonical_snomed_term": conflicting},
    ]
    if reverse:
        terms.reverse()
    matches = {
        "Diabetes mellitus": [
            SnomedCandidate("123", "Diabetes mellitus", "Diabetes mellitus (disorder)")
        ],
        "Ambiguous": [
            SnomedCandidate("456", "Dermatomyositis", "Dermatomyositis (disorder)"),
            SnomedCandidate("999", "Another", "Another (disorder)"),
        ],
        "Self": [SnomedCandidate("789", "Self", "Self (disorder)")],
    }
    (_, links), _, _ = run_extraction(
        "DM and DM",
        terms,
        lambda term, db: matches.get(term, []),
        snomed_id="789",
    )
    assert links == {}


@pytest.mark.parametrize(
    "content", ["invalid", "{}", "[null]", '[{"original_text": 3}]']
)
def test_invalid_model_output_fails_explicitly(content):
    with (
        patch("backend.services.snomed.settings") as settings,
        patch("backend.services.snomed._terminology_model") as model,
    ):
        settings.openrouter_api_key_lookup = "test-key"
        model.return_value.invoke.return_value = SimpleNamespace(content=content)
        with pytest.raises(ValueError):
            auto_link_terms("Article", MagicMock())


def test_auto_link_excludes_media_from_prompt_and_keeps_original_body():
    image_path = "/api/media/example/" + "b" * 64 + ".png"
    body = (
        "Clinical term.\n\n"
        f'![Figure term]({image_path} "Restricted caption; CC BY-NC 4.0")\n'
    )
    terms = [
        {"original_text": "Clinical term", "canonical_snomed_term": "Clinical term"},
        {"original_text": "Figure term", "canonical_snomed_term": "Figure term"},
    ]
    (returned_body, links), prompt, calls = run_extraction(body, terms)
    assert returned_body == body
    assert "Clinical term" in prompt
    assert "Figure term" not in prompt
    assert "Restricted caption" not in prompt
    assert image_path not in prompt
    assert links == {"Clinical term": "123 | Clinical term"}
    assert calls == 1


def test_unsupported_media_never_reaches_auto_link_model():
    with patch("backend.services.snomed._terminology_model") as model:
        with pytest.raises(ValueError, match="Unsupported article media"):
            auto_link_terms("![Image](https://example.org/photo.jpg)", MagicMock())
        model.assert_not_called()


def test_auto_link_uses_treatment_details_as_context_for_visible_terms():
    body = (
        '<span data-treatment-details="A proton pump inhibitor&#10;'
        'Start daily &amp; review." data-treatment-refs="guideline">**PPI**</span>'
    )
    terms = [
        {"original_text": "PPI", "canonical_snomed_term": "Proton pump inhibitor"},
        {
            "original_text": "proton pump inhibitor",
            "canonical_snomed_term": "Proton pump inhibitor",
        },
        {"original_text": "guideline", "canonical_snomed_term": "Guideline"},
    ]
    (returned_body, links), prompt, calls = run_extraction(body, terms)
    assert returned_body == body
    assert (
        "**PPI** (Treatment details: A proton pump inhibitor Start daily & review."
        in prompt
    )
    assert "data-treatment-" not in prompt
    assert links == {"PPI": "123 | Proton pump inhibitor"}
    assert calls == 1
