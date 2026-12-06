import pytest

from rag_scholar.schemas.chat import ChatResponse
from rag_scholar.services.langchain_citations import extract_citations_from_response

DOCS = [
    {"source": "first.pdf", "content": "First passage."},
    {
        "source": "second.pdf",
        "content": "Transect B had seven samples.",
        "metadata": {"page_label": "12"},
        "score": 0.78,
    },
]


@pytest.mark.parametrize("validate", [False, True])
def test_retrieval_alone_never_creates_citations(validate):
    text = "This is a long uncited sentence.\n\nThe other paragraph is also uncited."
    result = extract_citations_from_response(text, DOCS, validate)
    assert result["response"] == text
    assert result["citations"] == result["grouped_sources"] == result["sources"] == []


@pytest.mark.parametrize("marker", ["[#2]", "[CITE:2]", "CITATION_2"])
@pytest.mark.parametrize("validate", [False, True])
def test_only_explicit_passages_are_used(marker, validate):
    text = f"Seven samples {marker}. Again {marker}. Uncited sentence."
    result = extract_citations_from_response(text, DOCS, validate)
    assert (
        result["response"]
        == "Seven samples [CITE:2]. Again [CITE:2]. Uncited sentence."
    )
    assert result["sources"] == ["second.pdf"]
    assert len(result["citations"]) == 1
    citation = result["citations"][0]
    assert citation["id"] == 2
    assert citation["preview"] == "Transect B had seven samples."


@pytest.mark.parametrize("validate", [False, True])
def test_unresolvable_markers_never_select_a_neighbouring_passage(validate):
    result = extract_citations_from_response(
        "Wrong[#0][CITE:19]. Right[#2].", DOCS, validate
    )
    assert result["response"] == "Wrong. Right[CITE:2]."
    assert result["sources"] == ["second.pdf"]
    assert (
        extract_citations_from_response("Empty[#1].", [], validate)["citations"] == []
    )


def test_chat_response_exposes_the_source_id_excerpt_and_page_to_clients():
    result = extract_citations_from_response("Seven samples [#2].", DOCS)
    payload = ChatResponse(session_id="test", **result).model_dump(mode="json")
    (citation,) = payload["citations"]
    assert citation["id"] == "2"
    assert citation["source"] == "second.pdf"
    assert citation["preview"] == "Transect B had seven samples."
    assert citation["page"] == 12
    assert citation["relevance_score"] == 0.78
    assert "debug_info" not in citation
    assert "context_docs" not in payload


def test_unscored_passage_and_printed_page_label():
    result = extract_citations_from_response(
        "Preface [#1].",
        [
            {
                "source": "book.pdf",
                "content": "Preface.",
                "metadata": {"page_label": "iv"},
            }
        ],
    )
    (citation,) = ChatResponse(session_id="test", **result).citations
    assert citation.page is None
    assert citation.page_label == "iv"
    assert citation.relevance_score is None


@pytest.mark.parametrize("locator", ["p.45", "¶15", "Methods"])
def test_domain_citation_keeps_the_locator_and_references_only_the_named_source(
    locator,
):
    result = extract_citations_from_response(f"Seven samples [#2, {locator}].", DOCS)
    assert result["response"] == f"Seven samples ({locator}) [CITE:2]."
    assert result["sources"] == ["second.pdf"]
