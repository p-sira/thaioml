import logging
from functools import lru_cache
from time import perf_counter
from typing import Annotated
from urllib.parse import urlsplit

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from jwt.exceptions import (
    InvalidTokenError,
    PyJWKClientConnectionError,
    PyJWKClientError,
    PyJWKError,
    PyJWKSetError,
)

from backend.core.config import settings

security = HTTPBearer()


@lru_cache(maxsize=1)
def clerk_keys(issuer: str) -> PyJWKClient:
    url = urlsplit(issuer)
    if (
        url.scheme != "https"
        or not url.hostname
        or url.username is not None
        or url.path
        or url.query
        or url.fragment
    ):
        raise ValueError("Clerk issuer must be an HTTPS origin")
    return PyJWKClient(f"{issuer}/.well-known/jwks.json", timeout=5)


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    request: Request,
):
    """Verify the Clerk JWT intended for this API and return its claims."""
    started = perf_counter()
    issuer = settings.clerk_jwt_issuer.strip().rstrip("/")
    audience = settings.clerk_jwt_audience.strip()
    try:
        if not audience:
            raise ValueError("Clerk audience is required")
        keys = clerk_keys(issuer)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is unavailable",
        ) from None

    try:
        token = credentials.credentials
        signing_key = keys.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=issuer,
            audience=audience,
            options={"require": ["exp", "sub"]},
            leeway=5,
        )
        if not claims["sub"].strip():
            raise InvalidTokenError("Empty subject")
        if request.url.path in ("/snomed-search", "/snomed-warmup"):
            logging.getLogger("uvicorn.error").info(
                "SNOMED JWT verification path=%s ms=%.1f",
                request.url.path,
                (perf_counter() - started) * 1000,
            )
        return claims
    except PyJWKClientConnectionError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is unavailable",
        ) from None
    except (InvalidTokenError, PyJWKClientError, PyJWKError, PyJWKSetError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None


def require_role(allowed_roles: list[str]):
    """
    FastAPI dependency that enforces the current user has at least one of the allowed roles.
    Checks Clerk's `org_role` or custom `roles` array in the JWT claims.
    """

    def role_checker(user_data: Annotated[dict, Depends(get_current_user)]):
        # Clerk typically sets org_role (e.g., "org:admin") for the active organization
        org_role = user_data.get("org_role")

        # Check both snake_case and camelCase for public metadata
        public_metadata = user_data.get("public_metadata", {}) or user_data.get(
            "publicMetadata", {}
        )
        custom_roles = (
            public_metadata.get("roles", [])
            if isinstance(public_metadata, dict)
            else []
        )

        # Sometimes custom claims are placed at the root level of the JWT
        if not custom_roles:
            custom_roles = user_data.get("roles", [])

        all_user_roles = [org_role] if org_role else []
        if isinstance(custom_roles, list):
            all_user_roles.extend(custom_roles)
        elif isinstance(custom_roles, str):
            all_user_roles.append(custom_roles)

        if not any(role in allowed_roles for role in all_user_roles):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied",
            )
        return user_data

    return role_checker
