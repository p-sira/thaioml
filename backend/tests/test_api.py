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


@patch("backend.api.routes.rag_service")
def test_query_endpoint(mock_rag_service, client):
    mock_rag_service.query.return_value = "Mocked RAG response"

    response = client.post("/query", json={"query": "What is hypertension?"})

    assert response.status_code == 200
    assert response.json() == {"answer": "Mocked RAG response"}
    mock_rag_service.query.assert_called_once_with("What is hypertension?")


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
