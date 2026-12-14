"""Text-only boundary for article content sent to AI providers."""

import re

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

# Index only text prepared by the current policy. Old, unfiltered chunks must
# never be returned by a restored RAG service, even before reindexing.
AI_TEXT_POLICY = "article-text-only-v1"
AI_TEXT_POLICY_KEY = "ai_text_policy"


def article_ai_text(body: str) -> str:
    """Exclude all figure embeds (including alt, caption and path).

    Keep authored teaching text and ordinary source/citation links. The AI
    pipelines do not fetch those links or access media storage. Unsupported
    image syntax fails closed, independently of the figure's stated license.
    """
    lines = []
    for line in body.splitlines(keepends=True):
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
