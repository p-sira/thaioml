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


def test_media_exclusion_not_dependent_on_license_or_caption_spelling():
    body = (
        f'![Diagram \\] example]({IMAGE_PATH} "A \\"quoted\\" caption; CC BY 4.0")\n'
        f"{FIGURE}\n"
    )
    assert article_ai_text(body) == ""


@pytest.mark.parametrize("size", ["small", "medium", "large", "full"])
def test_sized_figures_are_excluded(size):
    assert article_ai_text(FIGURE.replace(IMAGE_PATH, f"{IMAGE_PATH}#size={size}")) == ""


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
