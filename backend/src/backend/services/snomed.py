import json
import re
from dataclasses import dataclass

from langchain_openai import ChatOpenAI
from pydantic import SecretStr
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from backend.core.config import settings
from backend.models.snomed import SnomedConcept, SnomedDescription
from backend.services.ai_text import article_ai_text

FSN_TYPE_ID = 900000000000003001


@dataclass(frozen=True)
class SnomedCandidate:
    id: str
    term: str
    fsn: str


def _strip_semantic_tag(text: str) -> str:
    return re.sub(r"\s*\([^)]*\)$", "", text).strip()


def _search_snomed_term(
    term: str, db: Session, exact: bool = False
) -> list[SnomedCandidate]:
    """Search the installed RF2 release, with one result per verified concept."""
    term = term.strip()
    if not term:
        return []

    fsn = aliased(SnomedDescription)
    description = SnomedDescription
    stmt = (
        select(description.concept_id, func.min(fsn.term).label("fsn"))
        .join(SnomedConcept, SnomedConcept.concept_id == description.concept_id)
        .join(fsn, fsn.concept_id == description.concept_id)
        .where(
            description.active.is_(True),
            SnomedConcept.active.is_(True),
            fsn.active.is_(True),
            fsn.type_id == FSN_TYPE_ID,
        )
        .group_by(description.concept_id)
    )
    if exact:
        normalized = func.lower(description.term)
        # Escape literal LIKE metacharacters in the query. Only FSNs may
        # match after stripping the final semantic tag.
        escaped = (
            term.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        stmt = stmt.where(
            or_(
                normalized == term.lower(),
                (description.type_id == FSN_TYPE_ID)
                & normalized.like(escaped + " (%)", escape="\\")
                & (
                    func.regexp_replace(normalized, r"\s*\([^)]*\)$", "")
                    == term.lower()
                ),
            )
        ).order_by(description.concept_id)
    else:
        distance = description.term.op("<->")(term)
        stmt = (
            stmt.where(distance < 0.3)
            .order_by(func.min(distance), description.concept_id)
            .limit(10)
        )

    return [
        SnomedCandidate(str(concept_id), _strip_semantic_tag(name), name)
        for concept_id, name in db.execute(stmt)
    ]


def suggest_snomed_term(query: str, db: Session) -> tuple[list[SnomedCandidate], str]:
    query = query.strip()
    if not query:
        raise ValueError("No SNOMED term supplied.")

    # 1. Direct search of all distinct, active RF2 concepts.
    match = _search_snomed_term(query, db, exact=True)
    if match:
        return match, "direct"

    # 2. AI Translation
    if not settings.openrouter_api_key_lookup:
        raise ValueError("OpenRouter API key missing.")

    snomed_llm = ChatOpenAI(
        base_url="https://openrouter.ai/api/v1",
        api_key=SecretStr(settings.openrouter_api_key_lookup),
        model=settings.openrouter_model_lookup,
        temperature=0.0,
    )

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
        matches = _search_snomed_term(name, db, exact=True)
        if not matches:
            matches = _search_snomed_term(name, db, exact=False)
        for candidate in matches:
            candidates.setdefault(candidate.id, candidate)
    if candidates:
        return list(candidates.values()), "llm"

    raise ValueError(f"No active SNOMED concept found for term: {query}")


def auto_link_terms(
    body: str, db: Session, title: str | None = None, snomed_id: str | None = None
) -> tuple[str, dict[str, str]]:
    text = article_ai_text(body)
    if not settings.openrouter_api_key_lookup:
        raise ValueError("OpenRouter API key missing.")

    snomed_llm = ChatOpenAI(
        base_url="https://openrouter.ai/api/v1",
        api_key=SecretStr(settings.openrouter_api_key_lookup),
        model=settings.openrouter_model_lookup,
        temperature=0.0,
    )

    prompt_text = f"""You are a medical terminology extraction system. 
Analyze the following markdown text and extract clinically significant terms (abbreviations, diseases, drugs, procedures). 
For each extracted term, predict the exact, canonical English SNOMED CT term name.
Article title: {title or "Not supplied"}
Skip already linked terms. A phrase mapping applies to all eligible occurrences of the exact phrase.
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
        if not orig or orig not in text or orig in ambiguous_phrases:
            continue

        key = canon.lower()
        if key not in resolved_terms:
            resolved_terms[key] = (
                _search_snomed_term(canon, db, exact=True) if canon else []
            )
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
