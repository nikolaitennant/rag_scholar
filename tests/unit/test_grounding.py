import json
from io import BytesIO

import pytest
from docx import Document
from fastapi import HTTPException

from rag_scholar.services.conversations import legacy_messages
from rag_scholar.services.grounding import checked_reply
from rag_scholar.services.library import parse_passages
from rag_scholar.utils.encryption import APIKeyEncryption


def test_claim_must_quote_its_selected_passage():
    passages = [
        {
            "content": "The survey took 21 days.",
            "source": "Survey.txt",
            "metadata": {"document_id": "survey"},
        },
        {"content": "Each room had two windows.", "source": "Buildings.txt"},
    ]
    raw = json.dumps(
        {
            "claims": [
                {"text": "It took three weeks.[#2]", "passage": 1, "quote": "21 days"},
                {
                    "text": "Every room was inspected.",
                    "passage": 1,
                    "quote": "two windows",
                },
                {
                    "text": "It was a citywide survey.",
                    "passage": 3,
                    "quote": "citywide",
                },
            ]
        }
    )
    answer = checked_reply(raw, passages)
    assert answer["response"] == "It took three weeks. [CITE:1]"
    assert answer["citations"][0]["preview"] == "21 days"
    assert answer["citations"][0]["document_id"] == "survey"


def test_word_table_text_is_searchable():
    doc = Document()
    doc.add_paragraph("Calibration sheet")
    doc.add_table(rows=1, cols=1).cell(0, 0).text = "Reference current: 24 mA"
    raw = BytesIO()
    doc.save(raw)
    assert "24 mA" in parse_passages("table.docx", raw.getvalue())[0]["content"]


def test_empty_source_is_reported():
    with pytest.raises(HTTPException) as exc:
        parse_passages("empty.txt", b"  ")
    assert exc.value.status_code == 422


def test_historical_messages_keep_their_cited_passages():
    context = {
        "context_docs": [
            {"source": "Early.pdf", "content": "The library opened in May."}
        ]
    }
    history = [
        json.dumps({"type": role, "content": content}).encode()
        for role, content in [
            ("human", "When did it open?"),
            ("ai", "In May [#1]."),
            ("system", "CITATION_METADATA: " + json.dumps(context)),
        ]
    ]
    saved = legacy_messages({"messages": history})
    assert [m["role"] for m in saved] == ["user", "assistant"]
    assert saved[1]["citations"][0]["source"] == "Early.pdf"


def test_provider_key_needs_persistent_encryption(monkeypatch):
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    with pytest.raises(ValueError, match="persistent"):
        APIKeyEncryption()
