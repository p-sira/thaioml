from unittest.mock import MagicMock, patch

import pytest

from backend.services.ai_text import (
    AI_TEXT_POLICY,
    AI_TEXT_POLICY_KEY,
    article_ai_text,
)

IMAGE_PATH = "/api/media/example/" + "a" * 64 + ".jpg"
FIGURE = f'![Third-party figure]({IMAGE_PATH} "Caption; Creator; CC BY-NC-ND 4.0")'


def test_media_exclusion_preserves_teaching_and_source_links():
    body = (
        "## Evaluation\n"
        "- Clinical teaching. [Source](https://example.org/paper)\n\n"
        f"  {FIGURE}\n"
        "- Next finding.\n"
    )
    assert article_ai_text(body) == (
        "## Evaluation\n"
        "- Clinical teaching. [Source](https://example.org/paper)\n\n"
        "- Next finding.\n"
    )
    assert article_ai_text(f"Before {FIGURE} after") == "Before  after"
    assert article_ai_text(f"- {FIGURE}\n") == ""
    assert article_ai_text("Plain **medical** text.") == "Plain **medical** text."


def test_shared_treatment_marker_keeps_teaching_text_and_optional_citations():
    marker = (
        '<span data-article-info="treatment" '
        'data-info-text="**Review** [term](snomed:73211009) [@guide]&#10;After follow-up" '
        'data-note-format="markdown">💊</span>'
    )
    assert article_ai_text(f"- Regimen{marker}.") == (
        "- Regimen (Treatment details: Review term [@guide] After follow-up)."
    )
    assert article_ai_text(f"- Regimen{marker}.", include_treatment_details=False) == "- Regimen."
    plain = '<span data-article-info="treatment" data-info-text="Check locally">💊</span>'
    assert article_ai_text(f"Regimen{plain}.") == "Regimen (Treatment details: Check locally)."


def test_media_exclusion_not_dependent_on_license_or_caption_spelling():
    body = (
        f'![Diagram \\] example]({IMAGE_PATH} "A \\"quoted\\" caption; CC BY 4.0")\n'
        f"{FIGURE}\n"
    )
    assert article_ai_text(body) == ""


@pytest.mark.parametrize("size", ["small", "medium", "large", "full"])
def test_sized_figures_are_excluded(size):
    assert (
        article_ai_text(FIGURE.replace(IMAGE_PATH, f"{IMAGE_PATH}#size={size}")) == ""
    )


def test_treatment_marks_keep_markdown_and_decoded_details():
    body = (
        '- <span data-treatment-details="Start &quot;low&quot; &amp; titrate.&#10;'
        'If BP &lt; 90, hold." data-treatment-refs="guide trial-2">'
        "**Carvedilol**</span> is preferred. "
        '<span data-treatment-details="Daily" data-treatment-refs="guide">PPI</span>'
    )
    assert article_ai_text(body) == (
        '- **Carvedilol** (Treatment details: Start "low" & titrate. '
        "If BP < 90, hold. [@guide; @trial-2]) is preferred. "
        "PPI (Treatment details: Daily [@guide])"
    )
    assert article_ai_text(body, include_treatment_details=False) == (
        "- **Carvedilol** is preferred. PPI"
    )


def test_treatment_marks_nested_inside_or_around_color_spans():
    body = (
        '<span data-text-color="blue">'
        '<span data-treatment-details="One" data-treatment-refs="guide">'
        '<span data-text-color="red">Drug</span></span></span>'
    )
    assert article_ai_text(body) == (
        '<span data-text-color="blue"><span data-text-color="red">Drug</span>'
        " (Treatment details: One [@guide])</span>"
    )


@pytest.mark.parametrize(
    "body",
    [
        '<span data-treatment-details="Daily" data-treatment-refs="guide" onclick="bad()">Drug</span>',
        '<span data-treatment-details="Daily" data-treatment-refs="invalid!">Drug</span>',
        '<span data-treatment-details="Daily" data-treatment-refs="">Drug</span>',
        '<span data-treatment-details="Daily" data-treatment-refs="guide">Drug',
        '<span data-treatment-details="Daily" data-treatment-refs="guide  trial">Drug</span>',
        '<span data-treatment-details="Daily" data-treatment-refs=" guide">Drug</span>',
        '<span data-treatment-details="Daily" data-treatment-refs="guide&#45;one">Drug</span>',
        '<span data-treatment-details="Daily" data-treatment-refs="guide\ttrial">Drug</span>',
        '<span data-treatment-details="   " data-treatment-refs="guide">Drug</span>',
        '<span data-treatment-details="a\x1fb" data-treatment-refs="guide">Drug</span>',
        '<span data-treatment-details="a&#0000000000000001;b" data-treatment-refs="guide">Drug</span>',
        '<span data-treatment-details="a&#0000000000000127;b" data-treatment-refs="guide">Drug</span>',
        '<span data-treatment-details="'
        + "a" * 4001
        + '" data-treatment-refs="guide">Drug</span>',
        '<span data-treatment-details="'
        + "😀" * 2001
        + '" data-treatment-refs="guide">Drug</span>',
    ],
)
def test_unsupported_treatment_marks_fail_closed(body):
    with pytest.raises(ValueError, match="article treatment mark"):
        article_ai_text(body)


def test_nested_treatment_marks_are_rejected():
    mark = '<span data-treatment-details="Daily" data-treatment-refs="guide">'
    with pytest.raises(ValueError, match="Nested article treatment marks"):
        article_ai_text(f"{mark}Drug {mark}Dose</span></span>")


@pytest.mark.parametrize(
    "selection",
    [
        "",
        "   ",
        "\x60Drug\x60",
        "Drug [@guide]",
        "Drug\nDose",
        f"Drug {FIGURE}",
    ],
)
def test_treatment_marks_require_ordinary_nonempty_inline_text(selection):
    mark = '<span data-treatment-details="Daily" data-treatment-refs="guide">'
    with pytest.raises(ValueError, match="article treatment mark"):
        article_ai_text(f"{mark}{selection}</span>")


def test_treatment_mark_must_not_cross_markdown_boundaries():
    mark = '<span data-treatment-details="Daily" data-treatment-refs="guide">'
    with pytest.raises(ValueError, match="article treatment mark"):
        article_ai_text(f"**{mark}Drug**</span>")
    assert article_ai_text(f"{mark}[Drug](snomed:123)</span>") == (
        "[Drug](snomed:123) (Treatment details: Daily [@guide])"
    )


def test_treatment_details_decode_once_and_retain_safe_literal_text():
    body = (
        '<span data-treatment-details="&amp;lt; &#10; &copy &copy; &#0; &#13;'
        r' A &lt; B &#124; &lt;em&gt;Literal&lt;/em&gt; \* &notanentity;" '
        'data-treatment-refs="guide guide trial">Drug</span>'
    )
    assert article_ai_text(body) == (
        "Drug (Treatment details: &lt; &copy © &#0; A < B | "
        "&lt;em&gt;Literal&lt;/em&gt; \\* ¬anentity; [@guide; @trial])"
    )


def test_treatment_details_length_matches_frontend_utf16_limit():
    body = (
        '<span data-treatment-details="'
        + "😀" * 2000
        + '" data-treatment-refs="guide">Drug</span>'
    )
    assert "😀" * 2000 in article_ai_text(body)


def test_treatment_literals_are_not_interpreted_as_marks():
    mark = (
        '<span data-treatment-details="Daily" data-treatment-refs="guide">Drug</span>'
    )
    invalid = '<span data-treatment-details="Daily" data-treatment-refs="">Drug</span>'
    examples = [
        f"\x60{invalid}\x60",
        f"\x60\x60 {mark} \x60\x60",
        f"\x60\x60\x60markdown\n{invalid}\n\x60\x60\x60",
        f"    {invalid}",
        f"\\{invalid}",
        '<span data-treatment-details="Daily" data-treatment-refs="',
    ]
    for example in examples:
        assert article_ai_text(example) == example
    body = f"\x60{mark}\x60 then {mark}"
    assert (
        article_ai_text(body)
        == f"\x60{mark}\x60 then Drug (Treatment details: Daily [@guide])"
    )


def test_treatment_marks_in_nested_list_and_table_preserve_literal_examples():
    mark = (
        '<span data-treatment-details="Daily" data-treatment-refs="guide">Drug</span>'
    )
    body = (
        f"- Parent\n    - Use {mark}.\n\n"
        f"> Quoted {mark}.\n\n"
        "| Example | Treatment |\n| --- | --- |\n"
        f"| \x60{mark}\x60 | A \\| B {mark} |\n"
    )
    expected = "Drug (Treatment details: Daily [@guide])"
    assert article_ai_text(body) == (
        f"- Parent\n    - Use {expected}.\n\n"
        f"> Quoted {expected}.\n\n"
        "| Example | Treatment |\n| --- | --- |\n"
        f"| \x60{mark}\x60 | A \\| B {expected} |\n"
    )


@pytest.mark.parametrize(
    "details",
    [
        "&lt;img src=&quot;https://example.org/photo.jpg&quot;&gt;",
        "&#33;[Photo](https://example.org/photo.jpg)",
        IMAGE_PATH.replace("/", "&#47;"),
        "data&#58;image/jpeg;base64,AAAA",
    ],
)
def test_media_hidden_in_treatment_details_fails_closed(details):
    body = f'<span data-treatment-details="{details}" data-treatment-refs="guide">Drug</span>'
    with pytest.raises(ValueError, match="Unsupported article media"):
        article_ai_text(body)


@pytest.mark.parametrize(
    "body",
    [
        "![External](https://example.org/photo.jpg)",
        "![Photo][ref]\n[ref]: https://example.org/photo.jpg",
        f'![Caption]({IMAGE_PATH}\n "Multiline caption")',
        f"![Missing caption]({IMAGE_PATH})",
        FIGURE.replace(IMAGE_PATH, f"{IMAGE_PATH}#size=invalid"),
        '<img src="https://example.org/photo.jpg">',
        '<picture><source srcset="example.jpg"></picture>',
        IMAGE_PATH,
        IMAGE_PATH.replace("/api/media/", "/media/"),
        "data:image/jpeg;base64,AAAA",
    ],
)
def test_unhandled_media_fails_closed(body):
    with pytest.raises(ValueError, match="Unsupported article media"):
        article_ai_text(body)


def test_ingestion_excludes_figures_before_chunking_and_marks_new_chunks(tmp_path):
    from backend.scripts.ingest import load_documents

    articles = tmp_path / "articles"
    articles.mkdir()
    published = "---\ntitle: Example\nreview_status: published\n---\n"
    (articles / "example.md").write_text(
        published + f"## Evaluation\n- Clinical teaching.\n\n  {FIGURE}\n"
        '## Treatment\n- <span data-treatment-details="Daily&#10;Review after 4 weeks" '
        'data-treatment-refs="guide">Drug</span>.\n'
    )
    (articles / "draft.md").write_text(
        published.replace("published", "drafting") + "Draft content"
    )
    chunks = load_documents(str(tmp_path))
    assert chunks
    assert all(d.metadata[AI_TEXT_POLICY_KEY] == AI_TEXT_POLICY for d in chunks)
    assert all(d.metadata["source"] == "articles/example.md" for d in chunks)
    combined = "\n".join(d.page_content for d in chunks)
    assert "Clinical teaching." in combined
    assert "Third-party figure" not in combined
    assert "Caption" not in combined
    assert IMAGE_PATH not in combined
    assert "Drug (Treatment details: Daily Review after 4 weeks [@guide])" in combined
    assert "data-treatment-" not in combined


def test_rag_filters_legacy_chunks():
    from backend.services.rag import RAGService

    with (
        patch("backend.services.rag.settings") as settings,
        patch("backend.services.rag.HuggingFaceEndpointEmbeddings"),
        patch("backend.services.rag.PGVector") as store,
        patch("backend.services.rag.ChatOpenAI"),
        patch("backend.services.rag.create_history_aware_retriever"),
        patch("backend.services.rag.create_stuff_documents_chain"),
        patch("backend.services.rag.create_retrieval_chain"),
    ):
        settings.huggingface_api_key_embedding = "test"
        settings.openrouter_api_key_rag = "test"
        store.return_value.as_retriever.return_value = MagicMock()
        RAGService().initialize()
        store.return_value.as_retriever.assert_called_once_with(
            search_kwargs={"k": 4, "filter": {AI_TEXT_POLICY_KEY: AI_TEXT_POLICY}}
        )
