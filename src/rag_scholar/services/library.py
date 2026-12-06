"""User-owned documents, original files and passages in Firebase."""

import hashlib
import io
import mimetypes
import re
from contextlib import ExitStack
from datetime import datetime, timezone
from functools import lru_cache
from itertools import islice
from pathlib import PurePath
from uuid import uuid4
from zipfile import ZipFile

import pdfplumber
from docx import Document as WordDocument
from fastapi import HTTPException
from google.api_core.exceptions import AlreadyExists, NotFound
from google.cloud import firestore, storage
from google.cloud.firestore_v1.base_query import FieldFilter
from google.cloud.firestore_v1.vector import Vector
from pdfminer.psexceptions import PSException
from pdfplumber.utils.exceptions import MalformedPDFException, PdfminerException
from pypdf import PdfReader

from rag_scholar.config.settings import get_settings
from rag_scholar.services.pdf_tables import extract_sections

MAX_BYTES = 8 * 1024 * 1024
MAX_CHUNKS = 220


@lru_cache(maxsize=1)
def database():
    return firestore.Client(project=get_settings().google_cloud_project)


@lru_cache(maxsize=1)
def bucket():
    settings = get_settings()
    client = storage.Client(project=settings.google_cloud_project)
    return client.bucket(
        settings.storage_bucket or f"{settings.google_cloud_project}.appspot.com"
    )


def user_root(uid):
    return database().collection("users").document(uid)


def doc_ref(uid, doc_id):
    return user_root(uid).collection("documents").document(doc_id)


def read_doc(uid, doc_id):
    data = doc_ref(uid, doc_id).get().to_dict()
    if not data or data.get("deleting"):
        raise HTTPException(404, "Document not found.")
    return data


def pdf_sections(raw):
    reader = PdfReader(io.BytesIO(raw))
    if reader.is_encrypted:
        raise HTTPException(422, "Unlock the PDF before uploading it.")
    layout_errors = (MalformedPDFException, PdfminerException, PSException, ValueError)
    with ExitStack() as stack:
        try:
            pages = stack.enter_context(pdfplumber.open(io.BytesIO(raw))).pages
        except layout_errors:
            pages = []
        for i, original in enumerate(reader.pages):
            sections = []
            if i < len(pages):
                page = pages[i]
                try:
                    sections = extract_sections(page)
                except layout_errors:
                    # Some accessible PDFs have a malformed drawing layer.
                    sections = []
                finally:
                    page.close()
            for section in sections or [original.extract_text() or ""]:
                yield i + 1, section


def parse_passages(filename, raw):
    suffix = PurePath(filename).suffix.lower()
    if suffix not in {".pdf", ".docx", ".txt", ".md"}:
        raise HTTPException(415, "Choose a PDF, Word, text or Markdown document.")
    try:
        if suffix == ".pdf":
            pages = pdf_sections(raw)
        elif suffix == ".docx":
            with ZipFile(io.BytesIO(raw)) as archive:
                if sum(item.file_size for item in archive.infolist()) > MAX_BYTES * 4:
                    raise HTTPException(413, "The expanded Word document is too large.")
            word = WordDocument(io.BytesIO(raw))
            paragraphs = [p.text for p in word.paragraphs]
            paragraphs.extend(
                " ".join(c.text for c in row.cells)
                for t in word.tables
                for row in t.rows
            )
            pages = [(None, "\n".join(paragraphs))]
        else:
            pages = [(None, raw.decode("utf-8-sig"))]

        passages = []
        for page_number, page_text in pages:
            # Use character offsets so source quotations retain paragraph and table rows.
            words = re.finditer(r"\S+", page_text)
            window = list(islice(words, 210))
            while window:
                content = page_text[window[0].start() : window[-1].end()]
                # Limit even inputs with no whitespace, e.g. OCR output or long URLs.
                for offset in range(0, len(content), 2200):
                    fragment = content[offset : offset + 2200].strip()
                    if not fragment:
                        continue
                    passages.append(
                        {
                            "content": fragment,
                            "page": page_number,
                        }
                    )
                    if len(passages) > MAX_CHUNKS:
                        raise HTTPException(
                            413,
                            "Split this document into smaller files before uploading.",
                        )
                following = list(islice(words, 175))
                if not following:
                    break
                window = window[-35:] + following
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(
            422,
            "The file could not be read. Try a text-based PDF or a UTF-8 text file.",
        ) from error
    if not passages:
        raise HTTPException(
            422,
            "No readable text was found. For a scan, upload a PDF with a text layer.",
        )
    return passages


def identity(filename, raw):
    return hashlib.sha256(filename.encode() + b"\0" + raw).hexdigest()


def save_document(
    uid, filename, raw, collection, passages, embeddings, embedding_model
):
    doc_id = identity(filename, raw)
    ref = doc_ref(uid, doc_id)
    existing = ref.get().to_dict()
    if existing:
        if existing.get("deleting"):
            raise HTTPException(
                409, "Deletion is in progress. Retry the upload shortly."
            )
        return doc_id, False
    generation = uuid4().hex
    blob = bucket().blob(f"users/{uid}/documents/{doc_id}/{generation}/original")
    blob.upload_from_string(
        raw,
        content_type=mimetypes.guess_type(filename)[0] or "application/octet-stream",
    )
    batch = database().batch()
    batch.create(
        ref,
        {
            "filename": filename,
            "document_id": doc_id,
            "collection": collection,
            "file_type": PurePath(filename).suffix.lower(),
            "file_size": len(raw),
            "upload_date": datetime.now(timezone.utc),
            "chunks_count": len(passages),
            "assigned_classes": [],
            "object_path": blob.name,
            "generation": generation,
            "library_version": 1,
        },
    )
    chunks = user_root(uid).collection("chunks")
    for n, passage in enumerate(passages):
        meta = {
            "document_id": doc_id,
            "source": filename,
            "ordinal": n,
            "page": passage["page"],
            "generation": generation,
        }
        record = {"content": passage["content"], "metadata": meta}
        if embeddings:
            record.update(
                {"embedding": Vector(embeddings[n]), "embedding_model": embedding_model}
            )
        batch.set(chunks.document(f"{doc_id}-{generation}-{n:04d}"), record)
    try:
        batch.commit()
    except AlreadyExists:
        blob.delete()
        read_doc(uid, doc_id)
        return doc_id, False
    except Exception:
        # A lost commit reply may already have published this object. Reconcile before cleanup.
        committed = ref.get().to_dict()
        if committed and committed.get("object_path") == blob.name:
            return doc_id, True
        blob.delete()
        raise
    return doc_id, True


def document_chunks(uid, doc_id, data):
    chunks = user_root(uid).collection("chunks")
    matches = list(
        chunks.where(filter=FieldFilter("metadata.document_id", "==", doc_id)).stream()
    )
    if not matches and not data.get("library_version"):
        # Some older chunks only carried the original filename.
        source = data.get("original_filename", data["filename"])
        matches = [
            item
            for item in chunks.where(
                filter=FieldFilter("metadata.source", "==", source)
            ).stream()
            if not item.to_dict().get("metadata", {}).get("document_id")
        ]
    if data.get("generation"):
        matches = [
            item
            for item in matches
            if item.to_dict()["metadata"].get("generation") == data["generation"]
        ]
    return matches


def class_ids(uid, doc_id, data):
    classes = data.get("assigned_classes", [])
    if classes or data.get("library_version") or data.get("classes_updated"):
        return classes
    chunks = document_chunks(uid, doc_id, data)
    return (
        chunks[0].to_dict().get("metadata", {}).get("assigned_classes", [])
        if chunks
        else []
    )


def public_document(uid, doc_id, data):
    return {
        "id": doc_id,
        "filename": data["filename"],
        "collection": data.get("collection", "database"),
        "chunks": data.get("chunks_count", 0),
        "file_size": data.get("file_size"),
        "file_type": data.get("file_type", ""),
        "upload_date": data.get("upload_date"),
        "assigned_classes": class_ids(uid, doc_id, data),
    }


def original(uid, doc_id, data):
    return bucket().blob(
        data.get("object_path") or f"users/{uid}/documents/{doc_id}/original"
    )


def delete_document(uid, doc_id):
    ref = doc_ref(uid, doc_id)

    @firestore.transactional
    def begin(transaction):
        data = ref.get(transaction=transaction).to_dict()
        if data and not data.get("deleting"):
            transaction.update(ref, {"deleting": True})
        return data

    data = begin(database().transaction())
    if not data:
        return
    for blob in (
        original(uid, doc_id, data),
        bucket().blob(f"users/{uid}/documents/{doc_id}/preview"),
    ):
        try:
            blob.delete()
        except NotFound:
            pass
    chunks = document_chunks(uid, doc_id, data)
    for start in range(0, len(chunks), 400):
        batch = database().batch()
        for chunk in chunks[start : start + 400]:
            batch.delete(chunk.reference)
        batch.commit()

    @firestore.transactional
    def finish(transaction):
        current = ref.get(transaction=transaction).to_dict() or {}
        if current.get("deleting") and current.get("object_path") == data.get(
            "object_path"
        ):
            transaction.delete(ref)

    finish(database().transaction())
