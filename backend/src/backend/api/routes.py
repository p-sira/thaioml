import logging
import os
from time import perf_counter
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from posthog import Posthog
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.core.auth import require_role
from backend.core.db import get_db
from backend.services.snomed import (
    SnomedCandidate,
    auto_link_terms,
    lookup_snomed_ids,
    search_snomed_picker,
    suggest_snomed_term,
    translate_snomed_term,
)

logger = logging.getLogger(__name__)
router = APIRouter()
require_terminology_role = require_role(["org:author", "org:admin", "author", "admin"])
require_redirect_editor = require_role(["admin", "editor_in_chief"])
posthog = Posthog(
    project_api_key=os.environ.get("POSTHOG_API_KEY", "disabled"),
    host=os.environ.get("POSTHOG_HOST", "https://app.posthog.com"),
    disabled=not os.environ.get("POSTHOG_API_KEY"),
)


def capture_terminology_event(
    request: Request, subject: str, event: str, properties: dict
) -> None:
    if request.headers.get("X-Analytics-Consent") != "granted":
        return
    try:
        posthog.capture(event, distinct_id=subject, properties=properties)
    except Exception:  # noqa: BLE001
        logger.warning("Terminology analytics capture failed")


@router.get("/")
def read_root():
    return {"message": "Welcome to ThaiOML API"}


@router.get("/health")
def health_check():
    return {"status": "ok"}


class SnomedSuggestRequest(BaseModel):
    query: str


class SnomedSearchRequest(SnomedSuggestRequest):
    translate: bool = False


class SnomedSuggestResponse(BaseModel):
    candidates: list[SnomedCandidate]
    id: str | None = None
    term: str | None = None


class SnomedLabelsRequest(BaseModel):
    ids: list[Annotated[str, StringConstraints(pattern=r"^[0-9]{6,18}$")]] = Field(
        min_length=1, max_length=42
    )


@router.post("/snomed-labels", dependencies=[Depends(require_redirect_editor)])
def snomed_labels(
    request: SnomedLabelsRequest,
    db: Annotated[Session, Depends(get_db)],
) -> dict[str, str]:
    return {
        candidate.id: candidate.fsn for candidate in lookup_snomed_ids(request.ids, db)
    }


@router.post(
    "/snomed-warmup",
    status_code=204,
    dependencies=[Depends(require_terminology_role)],
)
def snomed_warmup(db: Annotated[Session, Depends(get_db)]):
    started = perf_counter()
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503, detail="Terminology is unavailable"
        ) from None
    logging.getLogger("uvicorn.error").info(
        "SNOMED warm-up database ms=%.1f", (perf_counter() - started) * 1000
    )
    return Response(status_code=204)


@router.post(
    "/snomed-search",
    response_model=SnomedSuggestResponse,
    response_model_exclude_none=True,
    dependencies=[Depends(require_terminology_role)],
)
def snomed_search(
    request: SnomedSearchRequest,
    db: Annotated[Session, Depends(get_db)],
):
    search = translate_snomed_term if request.translate else search_snomed_picker
    return SnomedSuggestResponse(candidates=search(request.query, db))


@router.post(
    "/snomed-suggest",
    response_model=SnomedSuggestResponse,
    response_model_exclude_none=True,
)
def snomed_suggest(
    request: SnomedSuggestRequest,
    http_request: Request,
    db: Annotated[Session, Depends(get_db)],
    user_data: Annotated[dict, Depends(require_terminology_role)],
):
    try:
        candidates, match_type = suggest_snomed_term(request.query, db)
        selected = candidates[0] if len(candidates) == 1 else None
        capture_terminology_event(
            http_request,
            user_data["sub"],
            "title_check_performed",
            {"candidate_count": len(candidates), "match_type": match_type},
        )
        return SnomedSuggestResponse(
            candidates=candidates,
            id=selected.id if selected else None,
            term=selected.term if selected else None,
        )
    except ValueError as e:
        if "missing" in str(e).lower():
            raise HTTPException(status_code=500, detail=str(e))
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(e))


class AutoLinkRequest(BaseModel):
    body: str
    title: str | None = None
    snomed_id: str | None = None


class AutoLinkResponse(BaseModel):
    links: dict[str, str]
    body: str


@router.post("/auto-link", response_model=AutoLinkResponse)
def auto_link(
    request: AutoLinkRequest,
    http_request: Request,
    db: Annotated[Session, Depends(get_db)],
    user_data: Annotated[
        dict, Depends(require_role(["org:author", "org:admin", "author", "admin"]))
    ],
):
    try:
        modified_body, links = auto_link_terms(
            request.body, db, title=request.title, snomed_id=request.snomed_id
        )
        capture_terminology_event(
            http_request,
            user_data["sub"],
            "auto_link_used",
            {"num_links_found": len(links)},
        )
        return AutoLinkResponse(links=links, body=modified_body)
    except ValueError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(e))
