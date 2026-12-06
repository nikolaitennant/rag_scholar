"""Authenticated library operations. Uploaded originals never need a public URL."""

from pathlib import PurePath
from typing import Any, Literal
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    Response,
    UploadFile,
)
from google.api_core.exceptions import NotFound
from google.cloud import firestore
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from rag_scholar.config.settings import get_settings
from rag_scholar.services import grounding, library
from rag_scholar.services.user_profile import UserProfileService

from .auth import get_current_user

router = APIRouter()


def safe_name(filename: str | None) -> str:
    name = PurePath((filename or "").replace("\\", "/")).name.strip()
    if not name or len(name) > 200 or any(ord(c) < 32 for c in name):
        raise HTTPException(422, "Choose a filename of at most 200 characters.")
    return name


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    collection: str = Form("database", max_length=120),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    uid = current_user["id"]
    name = safe_name(file.filename)
    raw = await file.read(library.MAX_BYTES + 1)
    if len(raw) > library.MAX_BYTES:
        raise HTTPException(413, "The maximum file size is 8 MB.")
    settings = get_settings()
    profile = UserProfileService(settings)
    try:
        saved = await profile.get_user_api_settings(
            uid, with_key=not settings.local_model_url
        )
    except ValueError:
        # A document can still be indexed by its text while a user replaces a provider key.
        saved = {}

    def ingest() -> tuple[str, bool]:
        doc_id = library.identity(name, raw)
        existing = library.doc_ref(uid, doc_id).get().to_dict()
        if existing and not existing.get("deleting"):
            return doc_id, False
        passages = library.parse_passages(name, raw)
        client = grounding.model_client(saved.get("api_key"))
        vectors = grounding.embed(client, [p["content"] for p in passages])
        return library.save_document(
            uid, name, raw, collection, passages, vectors, settings.embedding_model
        )

    doc_id, created = await run_in_threadpool(ingest)
    if created:
        await profile.update_user_stats(uid, "documents_uploaded", 1)
    doc = await run_in_threadpool(library.read_doc, uid, doc_id)
    return {
        "id": doc_id,
        "filename": doc["filename"],
        "collection": collection,
        "file_type": doc["file_type"],
        "chunks": doc.get("chunks_count", 0),
        "status": "processed",
        "message": "Document ready"
        if created
        else "This document is already in your library.",
    }


@router.get("/")
def get_documents(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    uid = current_user["id"]
    return [
        library.public_document(uid, d.id, data)
        for d in library.user_root(uid).collection("documents").stream()
        if (data := d.to_dict()) and not data.get("deleting")
    ]


@router.get("/collections")
def get_collections(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[str]:
    return sorted({doc["collection"] for doc in get_documents(current_user)})


class Rename(BaseModel):
    filename: str = Field(min_length=1, max_length=200)


@router.put("/{document_id}")
def rename_document(
    document_id: str,
    update: Rename,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    uid = current_user["id"]
    data = library.read_doc(uid, document_id)
    name = safe_name(update.filename)
    library.doc_ref(uid, document_id).update(
        {
            "filename": name,
            "original_filename": data.get("original_filename", data["filename"]),
        }
    )
    return library.public_document(uid, document_id, library.read_doc(uid, document_id))


@router.delete("/{document_id}")
def remove_document(
    document_id: str, current_user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, str]:
    library.delete_document(current_user["id"], document_id)
    return {"message": "Document deleted"}


class Assignment(BaseModel):
    class_id: str = Field(min_length=1, max_length=256, pattern=r"^[^/]+$")
    operation: Literal["add", "remove"] = "add"


@router.post("/{document_id}/assign-class")
def assign_class(
    document_id: str,
    change: Assignment,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    uid = current_user["id"]
    data = library.read_doc(uid, document_id)
    if (
        change.operation == "add"
        and not library.user_root(uid)
        .collection("classes")
        .document(change.class_id)
        .get()
        .exists
    ):
        raise HTTPException(404, "Class not found.")
    ref = library.doc_ref(uid, document_id)
    existing = library.class_ids(uid, document_id, data)

    @firestore.transactional
    def assign(txn: firestore.Transaction) -> None:
        record = ref.get(transaction=txn).to_dict()
        if not record or record.get("deleting"):
            raise HTTPException(404, "Document not found.")
        ids = set(
            record["assigned_classes"]
            if record.get("classes_updated")
            else record.get("assigned_classes") or existing
        )
        if change.operation == "add":
            ids.add(change.class_id)
        else:
            ids.discard(change.class_id)
        txn.update(ref, {"assigned_classes": sorted(ids), "classes_updated": True})

    assign(library.database().transaction())
    return {"success": True, "message": "Class assignment updated"}


@router.get("/{document_id}/download")
def get_download(
    document_id: str,
    request: Request,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    data = library.read_doc(current_user["id"], document_id)
    return {
        "document_id": document_id,
        "filename": data["filename"],
        "file_type": data.get("file_type", ""),
        "download_url": str(request.url_for("read_original", document_id=document_id)),
    }


@router.get("/{document_id}/file", name="read_original")
def read_original(
    document_id: str, current_user: dict[str, Any] = Depends(get_current_user)
) -> Response:
    uid = current_user["id"]
    data = library.read_doc(uid, document_id)
    try:
        raw = library.original(uid, document_id, data).download_as_bytes()
    except NotFound as error:
        raise HTTPException(
            404, "This original is unavailable. Upload the file again to restore it."
        ) from error
    extension = data.get("file_type", "")
    mime = {
        ".txt": "text/plain",
        ".md": "text/plain",
        ".pdf": "application/pdf",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }
    return Response(
        raw,
        media_type=mime.get(extension, "application/octet-stream"),
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": f"inline; filename*=UTF-8''{quote(data['filename'], safe='')}",
        },
    )


@router.get("/{document_id}/summary")
async def summary(
    document_id: str, current_user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    uid = current_user["id"]
    settings = get_settings()
    saved = await grounding.reader_model_settings(UserProfileService(settings), uid)

    def generate() -> dict[str, Any]:
        doc = library.read_doc(uid, document_id)
        client = grounding.model_client(saved.get("api_key"))
        question = "What are the main findings and key points of this document?"
        passages = grounding.retrieve(
            uid, question, None, 8, client, only_document=document_id
        )
        result = grounding.answer_for_reader(uid, saved, client, question, passages, [])
        return {
            "document_id": document_id,
            "filename": doc["filename"],
            "summary": result["response"],
            "chunks_analyzed": len(passages),
            "file_type": doc.get("file_type", ""),
            "upload_date": doc.get("upload_date"),
        }

    return await run_in_threadpool(generate)
