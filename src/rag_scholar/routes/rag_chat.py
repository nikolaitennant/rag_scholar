"""Source-grounded conversation over the signed-in reader's documents."""

from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from rag_scholar.config.settings import get_settings
from rag_scholar.schemas.chat import ChatResponse
from rag_scholar.services import conversations, grounding, library
from rag_scholar.services.user_profile import UserProfileService

from .auth import get_current_user

router = APIRouter()


class ChatRequest(BaseModel):
    query: str = Field(min_length=1, max_length=4000)
    session_id: str | None = Field(
        None, max_length=250, min_length=1, pattern=r"^[^/]+$"
    )
    class_id: str | None = Field(None, max_length=250, min_length=1, pattern=r"^[^/]+$")
    class_name: str | None = Field(None, max_length=160)
    domain_type: str | None = Field(None, max_length=80)
    k: int = Field(5, ge=1, le=10)


@router.post("/chat", response_model=ChatResponse)
async def chat(
    request: ChatRequest, current_user: dict[str, Any] = Depends(get_current_user)
) -> ChatResponse:
    uid = current_user["id"]
    query = request.query.strip()
    if not query:
        raise HTTPException(422, "Enter a question.")
    settings = get_settings()
    profile = UserProfileService(settings)
    saved = await grounding.reader_model_settings(profile, uid)

    def respond() -> ChatResponse:
        sid = request.session_id or uuid4().hex
        ref = conversations.session_ref(uid, sid)
        old = ref.get().to_dict() or {}
        if old.get("deleting"):
            raise HTTPException(409, "This chat is being deleted.")
        class_id = request.class_id or old.get("class_id")
        if old and old.get("class_id") != class_id:
            raise HTTPException(409, "Start a new chat for a different class.")
        class_record = {}
        if class_id:
            class_record = (
                library.user_root(uid)
                .collection("classes")
                .document(class_id)
                .get()
                .to_dict()
            )
            if not class_record:
                raise HTTPException(404, "Class not found.")
        history = conversations.recent_messages(ref, old) if old else []
        # A short follow-up may only name its subject in the preceding question.
        previous = next(
            (m["content"] for m in reversed(history) if m["role"] == "user"), ""
        )
        search_text = (
            f"{query} {previous}" if previous and len(query.split()) < 8 else query
        )
        client = grounding.model_client(saved.get("api_key"))
        passages = grounding.retrieve(uid, search_text, class_id, request.k, client)
        result = grounding.answer_for_reader(
            uid, saved, client, query, passages, history
        )
        reply = ChatResponse(
            response=result["response"],
            citations=result["citations"],
            sources=result["sources"],
            session_id=sid,
            chat_name=old.get("name") or query[:72],
        )
        conversations.save_turn(
            ref,
            old,
            query,
            reply,
            class_id,
            class_record.get("name"),
            class_record.get("domain_type"),
        )
        return reply

    reply = await run_in_threadpool(respond)
    await profile.update_user_stats(uid, "total_chats", 1)
    return reply
