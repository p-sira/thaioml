from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.main import app
from backend.services.snomed import SnomedCandidate


def override_get_current_user():
    return {"org_role": "org:admin", "sub": "test_user_id"}


def override_get_db():
    yield "mocked_db_session"


@pytest.fixture(autouse=True)
def override_dependencies():
    app.dependency_overrides[get_current_user] = override_get_current_user
    app.dependency_overrides[get_db] = override_get_db
    yield
    app.dependency_overrides = {}


@pytest.fixture
def client():
    return TestClient(app)


@pytest.mark.parametrize("path", ["/query", "/chat"])
def test_ask_the_library_endpoints_are_disabled(client, path):
    assert client.post(path, json={}).status_code == 404


@patch("backend.api.routes.suggest_snomed_term")
def test_snomed_suggest_endpoint(mock_suggest, client):
    candidate = {
        "id": "123456",
        "term": "Hypertension",
        "fsn": "Hypertension (disorder)",
    }
    mock_suggest.return_value = ([SnomedCandidate(**candidate)], "direct")

    response = client.post("/snomed-suggest", json={"query": "hypertension"})

    assert response.status_code == 200
    assert response.json() == {
        "id": "123456",
        "term": "Hypertension",
        "candidates": [candidate],
    }
    mock_suggest.assert_called_once_with("hypertension", "mocked_db_session")


@patch("backend.api.routes.suggest_snomed_term")
def test_ambiguous_snomed_suggestion_has_no_implicit_selection(mock_suggest, client):
    candidates = [
        {
            "id": "123",
            "term": "Diabetes mellitus",
            "fsn": "Diabetes mellitus (disorder)",
        },
        {"id": "456", "term": "Dermatomyositis", "fsn": "Dermatomyositis (disorder)"},
    ]
    mock_suggest.return_value = (
        [SnomedCandidate(**item) for item in candidates],
        "direct",
    )
    response = client.post("/snomed-suggest", json={"query": "DM"})
    assert response.status_code == 200
    assert response.json() == {"candidates": candidates}


@pytest.mark.parametrize(
    ("translate", "service"),
    [(False, "search_snomed_picker"), (True, "translate_snomed_term")],
)
def test_picker_modes_return_empty_results_without_running_title_check(
    client, translate, service
):
    with (
        patch(f"backend.api.routes.{service}", return_value=[]) as search,
        patch("backend.api.routes.suggest_snomed_term") as check_title,
        patch("backend.api.routes.posthog.capture") as capture,
    ):
        response = client.post(
            "/snomed-search",
            json={"query": "เบาหวาน", "translate": translate},
            headers={"X-Analytics-Consent": "granted"},
        )
    assert response.status_code == 200
    assert response.json() == {"candidates": []}
    search.assert_called_once_with("เบาหวาน", "mocked_db_session")
    check_title.assert_not_called()
    capture.assert_not_called()


@patch("backend.api.routes.auto_link_terms")
def test_auto_link_endpoint(mock_auto_link, client):
    mock_auto_link.return_value = (
        "Patient has Hypertension.",
        {"Hypertension": "123456 | Hypertension"},
    )

    response = client.post("/auto-link", json={"body": "Patient has Hypertension."})

    assert response.status_code == 200
    data = response.json()
    assert "Hypertension" in data["links"]
    assert data["body"] == "Patient has Hypertension."
    mock_auto_link.assert_called_once_with(
        "Patient has Hypertension.", "mocked_db_session", title=None, snomed_id=None
    )


@pytest.mark.parametrize(
    ("roles", "status"),
    [
        (None, 401),
        (["author"], 403),
        (["editor_in_chief"], 200),
        (["admin"], 200),
    ],
)
@patch("backend.api.routes.lookup_snomed_ids")
def test_snomed_labels_requires_redirect_editor(lookup, client, roles, status):
    if roles is None:
        app.dependency_overrides.pop(get_current_user)
    else:
        app.dependency_overrides[get_current_user] = lambda: {
            "public_metadata": {"roles": roles},
            "sub": "test-user",
        }
    lookup.return_value = [SnomedCandidate("123456", "Example", "Example (disorder)")]

    response = client.post("/snomed-labels", json={"ids": ["123456", "654321"]})

    assert response.status_code == status
    if status == 200:
        assert response.json() == {"123456": "Example (disorder)"}
        lookup.assert_called_once_with(["123456", "654321"], "mocked_db_session")
    else:
        lookup.assert_not_called()


@pytest.mark.parametrize("consent", [None, "denied", "granted"])
@patch("backend.api.routes.posthog.capture")
@patch("backend.api.routes.suggest_snomed_term", return_value=([], "none"))
def test_snomed_analytics_requires_consent_and_omits_query(
    _suggest, capture, consent, client
):
    response = client.post(
        "/snomed-suggest",
        json={"query": "Example medical input"},
        headers={"X-Analytics-Consent": consent} if consent else {},
    )
    assert response.status_code == 200
    if consent == "granted":
        capture.assert_called_once_with(
            "title_check_performed",
            distinct_id="test_user_id",
            properties={"candidate_count": 0, "match_type": "none"},
        )
    else:
        capture.assert_not_called()


@patch("backend.api.routes.posthog.capture", side_effect=RuntimeError)
@patch("backend.api.routes.auto_link_terms", return_value=("Linked text", {}))
def test_auto_link_survives_analytics_failure(_link, capture, client):
    response = client.post(
        "/auto-link",
        json={"body": "Article text"},
        headers={"X-Analytics-Consent": "granted"},
    )
    assert response.status_code == 200
    assert response.json() == {"body": "Linked text", "links": {}}
    capture.assert_called_once_with(
        "auto_link_used",
        distinct_id="test_user_id",
        properties={"num_links_found": 0},
    )
