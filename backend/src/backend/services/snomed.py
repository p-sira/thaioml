import json
import logging
import re
from dataclasses import dataclass
from time import perf_counter
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.models.snomed import SnomedConcept, SnomedDescription

logger = logging.getLogger("uvicorn.error")

FSN_TYPE_ID = 900000000000003001


@dataclass(frozen=True)
class SnomedCandidate:
    id: str
    term: str
    fsn: str


def _strip_semantic_tag(text: str) -> str:
    return re.sub(r"\s*\([^)]*\)$", "", text).strip()


def lookup_snomed_ids(ids: list[str], db: Session) -> list[SnomedCandidate]:
    concept_ids = {
        int(value)
        for value in ids
        if re.fullmatch(r"[1-9][0-9]{0,18}", value) and int(value) <= 2**63 - 1
    }
    if not concept_ids:
        return []
    description = SnomedDescription
    stmt = (
        select(description.concept_id, func.min(description.term))
        .join(SnomedConcept, SnomedConcept.concept_id == description.concept_id)
        .where(
            description.concept_id.in_(concept_ids),
            description.active.is_(True),
            description.type_id == FSN_TYPE_ID,
            SnomedConcept.active.is_(True),
        )
        .group_by(description.concept_id)
        .order_by(description.concept_id)
    )
    return [
        SnomedCandidate(str(concept_id), _strip_semantic_tag(name), name)
        for concept_id, name in db.execute(stmt)
    ]


def _search_snomed_term(
    term: str,
    db: Session,
    match: Literal["id", "exact", "prefix", "fuzzy", "translated"] = "exact",
    *,
    limit: int | None = None,
) -> list[SnomedCandidate]:
    """Search the installed RF2 release, with one result per verified concept."""
    term = term.strip()
    if not term:
        return []

    if match == "id":
        return lookup_snomed_ids([term], db)

    description = SnomedDescription
    matches = select(description.concept_id).where(description.active.is_(True))
    score = None
    if match in ("exact", "prefix"):
        normalized = func.lower(description.term)
        lowercase = term.lower()
        escaped = (
            lowercase.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
    if match == "exact":
        # Both branches can seek into the same index. Check the semantic tag
        # only for FSNs whose prefix matches literally.
        matches = matches.where(normalized == lowercase).union_all(
            matches.where(
                description.type_id == FSN_TYPE_ID,
                normalized.like(escaped + " (%)", escape="\\"),
                func.regexp_replace(normalized, r"\s*\([^)]*\)$", "") == lowercase,
            )
        )
    elif match == "prefix":
        score = func.length(description.term)
        matches = matches.where(normalized.like(escaped + "%", escape="\\"))
    else:
        score = description.term.op("<->")(term)
        # The picker uses the GIN operator. Translated terms retain their
        # strict distance cutoff for title verification.
        matches = matches.where(
            description.term.bool_op("%")(term) if match == "fuzzy" else score < 0.3
        )
    if score is not None:
        matches = matches.add_columns(score.label("score"))
    matches = matches.subquery()
    concepts = select(matches.c.concept_id).group_by(matches.c.concept_id)
    if score is not None:
        concepts = concepts.add_columns(func.min(matches.c.score).label("score"))
    concepts = concepts.subquery()

    # Resolve names by concept ID after finding matches. A join can scan the
    # full descriptions table to find active FSNs even for a selective query.
    name = (
        select(func.min(description.term))
        .where(
            description.concept_id == concepts.c.concept_id,
            description.active.is_(True),
            description.type_id == FSN_TYPE_ID,
        )
        .scalar_subquery()
    )
    active = (
        select(SnomedConcept.active)
        .where(SnomedConcept.concept_id == concepts.c.concept_id)
        .scalar_subquery()
    )
    stmt = select(concepts.c.concept_id, name).where(
        active.is_(True), name.is_not(None)
    )
    if score is not None:
        stmt = stmt.order_by(concepts.c.score)
    stmt = stmt.order_by(concepts.c.concept_id)
    if limit is not None:
        stmt = stmt.limit(limit)

    return [
        SnomedCandidate(str(concept_id), _strip_semantic_tag(name), name)
        for concept_id, name in db.execute(stmt)
    ]


def search_snomed_picker(query: str, db: Session) -> list[SnomedCandidate]:
    query = query.strip()
    if not query:
        return []

    started = perf_counter()
    db.connection()
    logger.info("SNOMED connection checkout ms=%.1f", (perf_counter() - started) * 1000)
    stages: tuple[Literal["id", "exact", "prefix", "fuzzy"], ...] = ("exact",)
    if query.isascii() and query.isdecimal():
        stages = ("id",)
    elif sum(char.isalnum() for char in query) >= 3:
        stages = ("exact", "prefix", "fuzzy")
    for stage in stages:
        started = perf_counter()
        matches = _search_snomed_term(query, db, stage, limit=10)
        logger.info(
            "SNOMED query stage=%s ms=%.1f",
            stage,
            (perf_counter() - started) * 1000,
        )
        if matches:
            return matches
    return []


def suggest_snomed_term(query: str, db: Session) -> tuple[list[SnomedCandidate], str]:
    query = query.strip()
    if not query:
        raise ValueError("No SNOMED term supplied.")

    match = _search_snomed_term(query, db)
    if match:
        return match, "direct"

    candidates = translate_snomed_term(query, db)
    if candidates:
        return candidates, "llm"
    raise ValueError(f"No active SNOMED concept found for term: {query}")


def _terminology_model():
    if not settings.openrouter_api_key_lookup:
        raise ValueError("OpenRouter API key missing.")

    from langchain_openai import ChatOpenAI
    from pydantic import SecretStr

    return ChatOpenAI(
        base_url="https://openrouter.ai/api/v1",
        api_key=SecretStr(settings.openrouter_api_key_lookup),
        model=settings.openrouter_model_lookup,
        temperature=0.0,
    )


def translate_snomed_term(query: str, db: Session) -> list[SnomedCandidate]:
    query = query.strip()
    if not query:
        return []
    snomed_llm = _terminology_model()

    prompt_text = f"""You are a medical terminology translator. Translate the following user query into exact, canonical English SNOMED CT term names.
Query: '{query}'
If the query has several plausible clinical meanings, return each distinct meaning. Include the semantic tag when known.
Respond ONLY with the exact English terms, each enclosed in <term> tags. For example: <term>Myocardial infarction (disorder)</term>."""

    response = snomed_llm.invoke(prompt_text)
    content = str(response.content).strip()

    names = re.findall(r"<term>(.*?)</term>", content, re.IGNORECASE | re.DOTALL)
    if not names:
        names = [content.split("\n")[-1]]

    candidates: dict[str, SnomedCandidate] = {}
    for name in dict.fromkeys(name.strip().strip("'\"") for name in names):
        if not name:
            continue
        matches = _search_snomed_term(name, db)
        if not matches:
            matches = _search_snomed_term(name, db, "translated", limit=10)
        for candidate in matches:
            candidates.setdefault(candidate.id, candidate)
    return list(candidates.values())


def auto_link_terms(
    body: str, db: Session, title: str | None = None, snomed_id: str | None = None
) -> tuple[str, dict[str, str]]:
    from backend.services.ai_text import article_ai_text

    text = article_ai_text(body)
    visible_text = article_ai_text(body, include_treatment_details=False)
    snomed_llm = _terminology_model()

    prompt_text = f"""You are a medical terminology extraction system. 
Analyze the following markdown text and extract clinically significant terms (abbreviations, diseases, drugs, procedures). 
For each extracted term, predict the exact, canonical English SNOMED CT term name.
Article title: {title or "Not supplied"}
Skip already linked terms. A phrase mapping applies to all eligible occurrences of the exact phrase.
Treatment details provide clinical context; extract terms from the visible article text, not the details alone.
If a phrase has several meanings in this article or an unresolved occurrence, omit it entirely.
Include the semantic tag in canonical terms when known.
Output ONLY a valid JSON array of objects with keys "original_text" and "canonical_snomed_term".
Do not wrap in markdown blocks, just return raw JSON.

Text:
{text}
"""

    response = snomed_llm.invoke(prompt_text)
    content = str(response.content).strip()

    json_match = re.search(
        r"```(?:json)?\s*(\[\s*{.*?}\s*\])\s*```", content, re.DOTALL | re.IGNORECASE
    )
    if json_match:
        content_to_parse = json_match.group(1)
    else:
        array_match = re.search(r"(\[\s*{.*?}\s*\])", content, re.DOTALL)
        content_to_parse = array_match.group(1) if array_match else content

    try:
        extracted_terms = json.loads(content_to_parse.strip())
    except json.JSONDecodeError:
        raise ValueError("Terminology extraction returned invalid JSON.") from None

    if not isinstance(extracted_terms, list) or any(
        not isinstance(item, dict)
        or not isinstance(item.get("original_text"), str)
        or not isinstance(item.get("canonical_snomed_term"), str)
        for item in extracted_terms
    ):
        raise ValueError("Terminology extraction returned invalid term records.")

    final_links = {}
    resolved_terms: dict[str, list[SnomedCandidate]] = {}
    ambiguous_phrases: set[str] = set()

    for item in extracted_terms:
        orig = item.get("original_text", "").strip()
        canon = item.get("canonical_snomed_term", "").strip()
        if not orig or orig not in visible_text or orig in ambiguous_phrases:
            continue

        key = canon.lower()
        if key not in resolved_terms:
            resolved_terms[key] = _search_snomed_term(canon, db) if canon else []
        matches = resolved_terms[key]
        candidate = matches[0] if len(matches) == 1 else None
        # One unresolved, ambiguous or self-concept occurrence invalidates
        # the whole phrase mapping, even if another occurrence was resolved.
        if (
            candidate is None
            or candidate.id == str(snomed_id)
            or (title and orig.lower() == title.lower())
            or not candidate.id.isascii()
            or not candidate.id.isdecimal()
        ):
            final_links.pop(orig, None)
            ambiguous_phrases.add(orig)
            continue
        target = f"{candidate.id} | {candidate.term}"
        if orig in final_links and final_links[orig] != target:
            final_links.pop(orig)
            ambiguous_phrases.add(orig)
            continue
        final_links[orig] = target

    # The compiler inserts links through the Markdown AST, preserving the body.
    return body, final_links
