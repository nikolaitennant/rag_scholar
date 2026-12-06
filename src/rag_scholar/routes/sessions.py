"""Durable conversation history, scoped to the authenticated Firebase user."""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from rag_scholar.services import conversations, library

from .auth import get_current_user

router = APIRouter()


@router.get("/sessions")
def sessions(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    result = []
    for doc in (
        library.user_root(current_user["id"]).collection("chat_sessions").stream()
    ):
        data = doc.to_dict()
        if data.get("deleting"):
            continue
        old = conversations.legacy_messages(data)
        first = old[0]["content"] if old else ""
        created = data.get("created_at") or doc.create_time
        result.append(
            {
                "id": doc.id,
                "name": data.get("name")
                or data.get("chat_name")
                or first[:72]
                or "Chat",
                "created_at": created,
                "updated_at": data.get("updated_at") or created,
                "preview": data.get("preview", first[:80]),
                "message_count": data.get("message_count", len(old)),
                "class_id": data.get("class_id"),
                "class_name": data.get("class_name"),
                "domain": data.get("domain"),
            }
        )
    return sorted(result, key=lambda row: str(row["updated_at"]), reverse=True)


@router.get("/sessions/{session_id}/messages")
def messages(
    session_id: str, current_user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, list[dict[str, Any]]]:
    ref = conversations.session_ref(current_user["id"], session_id)
    data = ref.get().to_dict()
    if not data or data.get("deleting"):
        raise HTTPException(404, "Chat not found.")
    return {"messages": conversations.read_messages(ref, data)}


class Rename(BaseModel):
    name: str = Field(min_length=1, max_length=160)


@router.put("/sessions/{session_id}")
def rename(
    session_id: str,
    data: Rename,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    ref = conversations.session_ref(current_user["id"], session_id)
    if not ref.get().exists:
        raise HTTPException(404, "Chat not found.")
    ref.update({"name": data.name})
    return {"message": "Chat renamed"}


@router.delete("/sessions/{session_id}")
def delete(
    session_id: str, current_user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, str]:
    ref = conversations.session_ref(current_user["id"], session_id)
    if ref.get().exists:
        ref.update({"deleting": True})
        library.database().recursive_delete(ref)
    return {"message": "Chat deleted"}
