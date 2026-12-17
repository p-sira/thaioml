import time
from unittest.mock import Mock

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm
from jwt.exceptions import PyJWKClientConnectionError

from backend.core import auth
from backend.core.db import get_db
from backend.main import app

ISSUER = "https://clerk.example.invalid"
AUDIENCE = "thaioml-test-api"


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def clerk(monkeypatch):
    monkeypatch.setattr(auth.settings, "clerk_jwt_issuer", ISSUER)
    monkeypatch.setattr(auth.settings, "clerk_jwt_audience", AUDIENCE)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)
    jwk.update(kid="test-key", use="sig")
    auth.clerk_keys.cache_clear()
    monkeypatch.setattr(auth.PyJWKClient, "fetch_data", lambda _: {"keys": [jwk]})

    def bearer(**changes):
        claims = {
            "iss": ISSUER,
            "aud": AUDIENCE,
            "sub": "user_example",
            "exp": int(time.time()) + 60,
            "public_metadata": {"roles": ["author"]},
        }
        claims.update(changes)
        claims = {name: value for name, value in claims.items() if value is not None}
        token = jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test-key"})
        return {"Authorization": f"Bearer {token}"}

    yield bearer
    auth.clerk_keys.cache_clear()


@pytest.mark.parametrize(
    "path", ["/snomed-suggest", "/snomed-search", "/snomed-warmup"]
)
def test_missing_bearer_is_unauthorized(client, path):
    assert client.post(path, json={"query": "Example"}).status_code == 401


def test_malformed_bearer_is_unauthorized(client, clerk):
    response = client.post(
        "/snomed-suggest",
        json={"query": "Example"},
        headers={"Authorization": "Bearer invalid"},
    )
    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid authentication token"}


@pytest.mark.parametrize(
    "changes",
    [
        {"iss": None},
        {"iss": "https://another.example.invalid"},
        {"aud": None},
        {"aud": "another-api"},
        {"exp": None},
        {"exp": 1},
        {"sub": None},
        {"sub": ""},
    ],
)
def test_rejects_tokens_without_the_expected_claims(client, clerk, changes):
    response = client.post(
        "/snomed-suggest", json={"query": "Example"}, headers=clerk(**changes)
    )
    assert response.status_code == 401


@pytest.mark.parametrize("metadata", [{"roles": ["reader"]}, "invalid metadata"])
def test_insufficient_roles_return_a_generic_denial(client, clerk, metadata, capsys):
    response = client.post(
        "/snomed-suggest",
        json={"query": "Example"},
        headers=clerk(public_metadata=metadata),
    )
    assert response.status_code == 403
    assert response.json() == {"detail": "Access denied"}
    assert "user_example" not in capsys.readouterr().out


def test_accepts_author_on_both_terminology_routes(client, clerk, monkeypatch):
    monkeypatch.setattr(
        "backend.api.routes.suggest_snomed_term", lambda *_: ([], "none")
    )
    monkeypatch.setattr(
        "backend.api.routes.auto_link_terms", lambda body, *_, **__: (body, {})
    )
    headers = clerk()
    assert (
        client.post(
            "/snomed-suggest", json={"query": "Example"}, headers=headers
        ).status_code
        == 200
    )
    assert (
        client.post("/auto-link", json={"body": "Example"}, headers=headers).status_code
        == 200
    )


def test_missing_auth_config_is_unavailable(client, clerk, monkeypatch):
    monkeypatch.setattr(auth.settings, "clerk_jwt_audience", "")
    response = client.post(
        "/snomed-suggest", json={"query": "Example"}, headers=clerk()
    )
    assert response.status_code == 503


def test_key_service_failure_is_unavailable(client, clerk, monkeypatch):
    def unavailable(_):
        raise PyJWKClientConnectionError("synthetic connection failure")

    monkeypatch.setattr(auth.PyJWKClient, "fetch_data", unavailable)
    response = client.post(
        "/snomed-suggest", json={"query": "Example"}, headers=clerk()
    )
    assert response.status_code == 503
    assert response.json() == {"detail": "Authentication is unavailable"}


def test_warmup_executes_only_for_terminology_roles(client, clerk, monkeypatch):
    db = Mock()
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: db)
    assert (
        client.post(
            "/snomed-warmup", headers=clerk(public_metadata={"roles": ["reader"]})
        ).status_code
        == 403
    )
    db.execute.assert_not_called()

    response = client.post("/snomed-warmup", headers=clerk())
    assert response.status_code == 204
    assert response.content == b""
    db.execute.assert_called_once()
    assert str(db.execute.call_args.args[0]) == "SELECT 1"
