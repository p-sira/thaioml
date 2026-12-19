"""Text-only boundary for article content sent to AI providers."""

import re
from html import escape, unescape

from markdown_it import MarkdownIt
from markdown_it.common.utils import unescapeAll
from markdown_it.rules_inline import html_inline
from markdown_it.rules_inline.state_inline import StateInline
from markdown_it.token import Token

# The canonical Studio image format is a single-line Markdown image with an
# article-owned, content-addressed raster path and a double-quoted caption.
# Match only this contract; reject other image forms rather than accidentally
# sending an unsupported image reference, alt text, or caption to a provider.
_MANAGED_IMAGE = re.compile(
    r"!\[(?:\\[^\r\n]|[^\]\\\r\n])*\]"
    r"\(/api/media/[A-Za-z0-9][A-Za-z0-9_-]*/[a-f0-9]{64}\.(?:png|jpg|webp|gif)"
    r"(?:#size=(?:small|medium|large|full))?"
    r'[ \t]+"(?:\\[^\r\n]|[^"\\\r\n])*"[ \t]*\)'
)
_UNSUPPORTED_MEDIA = re.compile(
    r"!\[|<(?:img|picture|svg|video|audio|iframe|object|embed|source)\b"
    r"|/(?:api/)?media/[A-Za-z0-9][A-Za-z0-9_-]*/[a-f0-9]{64}\."
    r"|data:image/",
    re.IGNORECASE,
)
_EMPTY_LIST_ITEM = re.compile(r"[ \t]*(?:[-+*]|\d+[.)])[ \t]*")

# Only the canonical treatment attributes are accepted. Scan ordinary span
# boundaries as well, so nested text-color or treatment marks close correctly.
_SPAN_OPEN = re.compile(r"<span(?:\s[\s\S]*?)?>", re.IGNORECASE)
_SPAN_CLOSE = re.compile(r"</span\s*>", re.IGNORECASE)
_TREATMENT_MARK = re.compile(
    r'<span data-treatment-details="([^"<>\r\n]*)" '
    r'data-treatment-refs="([^"<>\r\n]*)">'
)
_TREATMENT_NOTE = re.compile(
    r'<span data-article-info="treatment" data-info-text="([^"<>\r\n]*)"'
    r'( data-note-format="markdown")?>'
)
_RESERVED_TREATMENT = re.compile(r"\bdata-treatment-(?:details|refs)\b", re.IGNORECASE)
_REFERENCE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*")
_CITATION = re.compile(
    r"\[@[A-Za-z0-9][A-Za-z0-9_-]*(?:\s*;\s*@[A-Za-z0-9][A-Za-z0-9_-]*)*\]"
)
_HTML_ENTITY = re.compile(r"&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][a-zA-Z\d]*);", re.ASCII)
_RAW_HTML = re.compile(r"<(?:/?[A-Za-z][\w:-]*(?=[\s/>]|$)|[!?])[^<>]*(?:>|$)")
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_JS_WHITESPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def _positioned_html_inline(state: StateInline, silent: bool) -> bool:
    """Record actual HTML token positions, never scanning code or escapes."""
    start = state.pos
    matched = html_inline(state, silent)
    if matched and not silent:
        state.tokens[-1].meta["source_range"] = (start, state.pos)
    return matched


def _citation_inline(state: StateInline, silent: bool) -> bool:
    if silent or state.linkLevel > 0:
        return False
    match = _CITATION.match(state.src, state.pos, state.posMax)
    if not match:
        return False
    state.push("thaioml_citation", "", 0).content = match.group()
    state.pos = match.end()
    return True


_MARKDOWN = MarkdownIt("default", {"html": True})
_MARKDOWN.inline.ruler.at("html_inline", _positioned_html_inline)
_MARKDOWN.inline.ruler.after("link", "thaioml_citation", _citation_inline)

_NOTE_MARKDOWN = MarkdownIt("default", {"html": False})
_NOTE_MARKDOWN.disable(["image", "autolink", "strikethrough"])
_NOTE_MARKDOWN.validateLink = lambda url: bool(
    re.fullmatch(r"snomed:(?://)?[0-9]+", url, re.I)
)
_NOTE_MARKDOWN.inline.ruler.after("link", "thaioml_citation", _citation_inline)

# Index only text prepared by the current policy. Old, unfiltered chunks must
# never be returned by a restored RAG service, even before reindexing.
AI_TEXT_POLICY = "article-text-only-v1"
AI_TEXT_POLICY_KEY = "ai_text_policy"


def _decode_entity(match: re.Match[str]) -> str:
    entity = match.group()
    # Match the frontend's single pass over semicolon-terminated entities.
    # Markdown-it preserves invalid short numeric entities; HTML5 decoding
    # supplies its named-entity fallback (including recognized prefixes).
    if len(entity) > 34:
        return entity
    if re.fullmatch(r"&#(?:[xX][0-9a-fA-F]{1,8}|\d{1,8});", entity):
        return unescapeAll(entity)
    if entity.startswith("&#"):
        # The frontend delegates longer numeric entities to the HTML5
        # decoder, which preserves noncharacters and controls for subsequent
        # validation. Python's html.unescape silently drops some of them.
        code = int(entity[3:-1], 16) if entity[2] in "xX" else int(entity[2:-1])
        if code == 0 or code > 0x10FFFF or 0xD800 <= code <= 0xDFFF:
            return "\ufffd"
        if 0x80 <= code <= 0x9F:
            try:
                return bytes([code]).decode("cp1252")
            except UnicodeDecodeError:
                pass
        return chr(code)
    return unescape(entity)


def _treatment_text(mark: re.Match[str]) -> str:
    details = _HTML_ENTITY.sub(_decode_entity, mark[1])
    details = "\n".join(
        line.strip(_JS_WHITESPACE)
        for line in details.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    ).strip(_JS_WHITESPACE)
    refs = list(dict.fromkeys(mark[2].split(" ")))
    if (
        not details
        or len(details.encode("utf-16-le", errors="surrogatepass")) > 8000
        or _CONTROL.search(details)
        or any(not _REFERENCE_ID.fullmatch(ref) for ref in refs)
    ):
        raise ValueError("Unsupported article treatment mark syntax in AI input.")
    # Reject decoded media, even inside a plain-text attribute. Other markup
    # examples are valid literal details, so keep them inert in Markdown.
    if _UNSUPPORTED_MEDIA.search(details):
        raise ValueError("Unsupported article media syntax in AI input.")
    details = _RAW_HTML.sub(lambda match: escape(match.group(), quote=False), details)
    # Keep details with the selected phrase and avoid creating a new heading
    # from a line in the plain-text attribute during ingestion.
    text = " ".join(details.split())
    return f" (Treatment details: {text} [@{'; @'.join(refs)}])"


def _treatment_note_text(mark: re.Match[str]) -> str:
    note = _HTML_ENTITY.sub(_decode_entity, mark[1])
    if _UNSUPPORTED_MEDIA.search(note):
        raise ValueError("Unsupported article media syntax in AI input.")
    if mark[2]:
        inline = _NOTE_MARKDOWN.parseInline(note)[0].children or []
        note = "".join(
            "\n" if token.type in {"softbreak", "hardbreak"} else token.content
            for token in inline
        )
    note = _RAW_HTML.sub(lambda match: escape(match.group(), quote=False), note)
    return f" (Treatment details: {' '.join(note.split())})"


def _inline_treatment_edits(
    token: Token, include_details: bool
) -> list[tuple[int, int, str]]:
    edits = []
    spans: list[tuple[str, int] | None] = []
    selected: list[str] = []
    children = token.children or []
    skip_through = -1
    for index, child in enumerate(children):
        if index <= skip_through:
            continue
        active = any(span is not None for span in spans)
        if active:
            if child.type == "text":
                selected.append(child.content)
            if child.type in {
                "image",
                "code_inline",
                "thaioml_citation",
                "softbreak",
                "hardbreak",
            }:
                raise ValueError(
                    "Unsupported article treatment mark selection in AI input."
                )
        if child.type != "html_inline":
            continue
        source = child.content
        start, end = child.meta["source_range"]
        note = _TREATMENT_NOTE.fullmatch(source)
        if note and index + 2 < len(children):
            symbol, closing = children[index + 1:index + 3]
            if (
                symbol.type == "text"
                and symbol.content == "💊"
                and closing.type == "html_inline"
                and closing.content == "</span>"
            ):
                _, note_end = closing.meta["source_range"]
                text = _treatment_note_text(note)
                edits.append((start, note_end, text if include_details else ""))
                skip_through = index + 2
                continue
        mark = _TREATMENT_MARK.fullmatch(source)
        if mark:
            if active:
                raise ValueError("Nested article treatment marks in AI input.")
            spans.append((_treatment_text(mark), child.level))
            selected.clear()
            edits.append((start, end, ""))
        elif _RESERVED_TREATMENT.search(source):
            raise ValueError("Unsupported article treatment mark syntax in AI input.")
        elif _SPAN_OPEN.fullmatch(source):
            if not re.search(r"/\s*>$", source):
                spans.append(None)
        elif _SPAN_CLOSE.fullmatch(source):
            detail = spans.pop() if spans else None
            if detail is not None:
                text, level = detail
                if child.level != level or not "".join(selected).strip(_JS_WHITESPACE):
                    raise ValueError(
                        "Unsupported article treatment mark selection in AI input."
                    )
                edits.append((start, end, text if include_details else ""))
    if any(detail is not None for detail in spans):
        raise ValueError("Unclosed article treatment mark in AI input.")
    return edits


def _inline_source_offsets(
    token: Token,
    lines: list[str],
    line_starts: list[int],
    cursors: dict[int, int],
    in_table: bool,
) -> list[int] | None:
    """Map parser inline offsets back to the original Markdown source.

    The block parser strips list/quote prefixes and table-cell whitespace.
    Table cells also unescape pipes. Track each cell in source order so a
    literal example identical to a later real annotation stays untouched.
    """
    if token.map is None:
        return None
    positions: list[int] = []
    for row, inline_line in enumerate(token.content.split("\n"), token.map[0]):
        if row >= token.map[1]:
            return None
        raw = lines[row]
        if in_table:
            fragments = list(re.finditer(r"\\\||.", raw))
            source = "".join(fragment.group()[-1] for fragment in fragments)
            offsets = [fragment.start() for fragment in fragments] + [len(raw)]
        else:
            source = raw
            offsets = range(len(raw) + 1)
        col = source.find(inline_line, cursors.get(row, 0))
        if col < 0:
            return None
        end = col + len(inline_line)
        positions.extend(line_starts[row] + offsets[i] for i in range(col, end + 1))
        cursors[row] = end
    return positions


def _expand_treatment_marks(body: str, include_details: bool) -> str:
    if "data-treatment-" not in body.lower() and 'data-article-info="treatment"' not in body:
        return body
    body = body.replace("\r\n", "\n").replace("\r", "\n")
    lines = body.split("\n")
    line_starts = [0]
    for line in lines[:-1]:
        line_starts.append(line_starts[-1] + len(line) + 1)

    edits: list[tuple[int, int, str]] = []
    cursors: dict[int, int] = {}
    in_table = False
    for token in _MARKDOWN.parse(body):
        if token.type == "html_block" and _RESERVED_TREATMENT.search(token.content):
            raise ValueError("Unsupported article treatment mark syntax in AI input.")
        if token.type == "table_open":
            in_table = True
        elif token.type == "table_close":
            in_table = False
        elif token.type == "inline":
            replacements = _inline_treatment_edits(token, include_details)
            positions = _inline_source_offsets(
                token, lines, line_starts, cursors, in_table
            )
            if not replacements:
                continue
            if positions is None:
                raise ValueError("Cannot locate article treatment mark in AI input.")
            for start, end, replacement in replacements:
                source_start, source_end = positions[start], positions[end]
                if body[source_start:source_end] != token.content[start:end]:
                    raise ValueError(
                        "Cannot locate article treatment mark in AI input."
                    )
                edits.append((source_start, source_end, replacement))

    for start, end, replacement in sorted(edits, reverse=True):
        body = body[:start] + replacement + body[end:]
    return body


def article_ai_text(body: str, *, include_treatment_details: bool = True) -> str:
    """Exclude all figure embeds (including alt, caption and path).

    Keep authored teaching text and ordinary source/citation links. The AI
    pipelines do not fetch those links or access media storage. Unsupported
    image syntax fails closed, independently of the figure's stated license.
    Treatment marks become their visible Markdown and associated plain text.
    Auto Link can omit the details when checking candidate phrase occurrences.
    """
    lines = []
    for line in _expand_treatment_marks(body, include_treatment_details).splitlines(
        keepends=True
    ):
        clean, count = _MANAGED_IMAGE.subn("", line)
        if count and (
            not clean.strip() or _EMPTY_LIST_ITEM.fullmatch(clean.rstrip("\r\n"))
        ):
            continue
        lines.append(clean)
    text = "".join(lines)
    if _UNSUPPORTED_MEDIA.search(text):
        raise ValueError("Unsupported article media syntax in AI input.")
    return text
