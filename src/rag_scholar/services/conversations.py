"""Read both historical LangChain records and atomically stored question/answer pairs."""

import json
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from google.cloud import firestore

from rag_scholar.schemas.chat import ChatCitation, ChatResponse
from rag_scholar.services.langchain_citations import extract_citations_from_response
from rag_scholar.services.library import database, user_root


def session_ref(uid: str, sid: str) -> firestore.DocumentReference:
    ref: firestore.DocumentReference = (
        user_root(uid).collection("chat_sessions").document(sid)
    )
    return ref


def legacy_messages(data: dict[str, Any]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for entry in data.get("messages", []):
        try:
            value = json.loads(entry) if isinstance(entry, (bytes, str)) else entry
            role = value.get("type", value.get("role"))
            content = value.get("data", value).get("content", "")
            if (
                role == "system"
                and content.startswith("CITATION_METADATA: ")
                and result
                and result[-1]["role"] == "assistant"
            ):
                context = json.loads(content.removeprefix("CITATION_METADATA: ")).get(
                    "context_docs", []
                )
                annotated = extract_citations_from_response(
                    result[-1]["content"], context
                )
                result[-1].update(
                    content=annotated["response"],
                    sources=annotated["sources"],
                    citations=[
                        ChatCitation.model_validate(c).model_dump()
                        for c in annotated["citations"]
                    ],
                )
            elif role in {"human", "user", "ai", "assistant"}:
                result.append(
                    {
                        "role": "user" if role in {"human", "user"} else "assistant",
                        "content": content,
                    }
                )
        except (KeyError, ValueError, TypeError):
            continue
    return result


def read_messages(
    ref: firestore.DocumentReference, data: dict[str, Any]
) -> list[dict[str, Any]]:
    messages = legacy_messages(data)
    if not data.get("messages") and not data.get("turn_format"):
        old_messages = [s.to_dict() for s in ref.collection("messages").stream()]
        messages += sorted(old_messages, key=lambda m: str(m.get("timestamp", "")))
    for pair in ref.collection("turns").order_by("created_at").stream():
        messages.extend(pair.to_dict()["messages"])
    return messages


def recent_messages(
    ref: firestore.DocumentReference, data: dict[str, Any]
) -> list[dict[str, Any]]:
    recent = list(
        ref.collection("turns")
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(3)
        .stream()
    )
    messages = [
        message for turn in reversed(recent) for message in turn.to_dict()["messages"]
    ]
    if len(messages) < 6 and not data.get("turn_format"):
        return read_messages(ref, data)[-6:]
    return messages


def save_turn(
    ref: firestore.DocumentReference,
    before: dict[str, Any] | None,
    query: str,
    reply: ChatResponse,
    class_id: str | None,
    class_name: str | None,
    domain: str | None,
) -> None:
    now = datetime.now(timezone.utc).isoformat()
    pair = ref.collection("turns").document()
    user = {"role": "user", "content": query, "timestamp": now}
    assistant = {
        "role": "assistant",
        "content": reply.response,
        "timestamp": now,
        "citations": [c.model_dump() for c in reply.citations],
        "sources": reply.sources,
    }

    @firestore.transactional
    def save(transaction: firestore.Transaction) -> None:
        current = ref.get(transaction=transaction).to_dict()
        if before and not current:
            raise HTTPException(409, "This chat was deleted. Start a new chat.")
        if current and (current.get("deleting") or current.get("class_id") != class_id):
            raise HTTPException(409, "This chat has changed. Reopen it before sending.")
        values = {"updated_at": now, "message_count": firestore.Increment(2)}
        if current and "message_count" not in current:
            values["message_count"] = len(legacy_messages(current)) + 2
        if not current:
            values.update(
                {
                    "created_at": now,
                    "name": reply.chat_name,
                    "preview": query[:80],
                    "class_id": class_id,
                    "class_name": class_name,
                    "domain": domain,
                    "turn_format": 1,
                }
            )
        transaction.set(ref, values, merge=True)
        transaction.create(
            pair,
            {"created_at": firestore.SERVER_TIMESTAMP, "messages": [user, assistant]},
        )

    save(database().transaction())
