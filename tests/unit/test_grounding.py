import json
from io import BytesIO

import pytest
from docx import Document
from fastapi import HTTPException

from rag_scholar.services.conversations import legacy_messages
from rag_scholar.services.grounding import checked_reply, numbered_excerpts
from rag_scholar.services.library import parse_passages
from rag_scholar.utils.encryption import APIKeyEncryption


def test_claim_requires_an_existing_excerpt_and_cannot_supply_its_own_marker():
    passages = [
        {
            "content": "The survey took 21 days.",
            "source": "Survey.txt",
            "metadata": {"document_id": "survey"},
        },
        {"content": "Each room had two windows.", "source": "Buildings.txt"},
    ]
    excerpts, _ = numbered_excerpts(passages)
    claims = [
        {"text": "It took three weeks.[#2]", "evidence_id": 1},
        {"text": "Every room was inspected.", "evidence_id": 3},
        {"text": "Someone signed the survey.", "evidence_id": 0},
    ]
    answer = checked_reply(json.dumps({"claims": claims}), excerpts)
    assert answer["response"] == "It took three weeks. [CITE:1]"
    assert answer["citations"][0]["preview"] == "The survey took 21 days."
    assert answer["citations"][0]["document_id"] == "survey"


def test_two_claims_from_one_passage_open_their_own_evidence():
    passages = [
        {"content": "A survey took 21 days. It cost 80 pounds.", "source": "Study.txt"}
    ]
    excerpts, _ = numbered_excerpts(passages)
    claims = [
        {"evidence_id": 1, "text": "It took 21 days."},
        {"evidence_id": 2, "text": "It cost 80 pounds."},
    ]
    answer = checked_reply(json.dumps({"claims": claims}), excerpts)
    assert [c["preview"] for c in answer["citations"]] == [
        "A survey took 21 days.",
        "It cost 80 pounds.",
    ]
    assert answer["response"] == "It took 21 days. [CITE:1] It cost 80 pounds. [CITE:2]"
    abstention = checked_reply(json.dumps({"claims": []}), excerpts)
    assert abstention["citations"] == [] and "[CITE:" not in abstention["response"]


def test_word_table_text_is_searchable():
    doc = Document()
    doc.add_paragraph("Calibration sheet")
    doc.add_table(rows=1, cols=1).cell(0, 0).text = "Reference current: 24 mA"
    raw = BytesIO()
    doc.save(raw)
    assert "24 mA" in parse_passages("table.docx", raw.getvalue())[0]["content"]


def test_numbered_table_rows_remain_readable_as_source_evidence():
    raw = b"Flight  Day  Duration\n1  58  39.1 seconds\n2  61  51.9 seconds"
    chunks = parse_passages("field-log.txt", raw)
    excerpts, _ = numbered_excerpts([{**chunks[0], "source": "field-log.txt"}])
    assert [item["content"] for item in excerpts] == raw.decode().splitlines()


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
