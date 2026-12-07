"""Purge one confirmed reader's legacy workspace. Run with the project's admin identity."""

import argparse
from datetime import datetime, timedelta, timezone

from firebase_admin import auth
from google.api_core.exceptions import NotFound
from google.cloud.firestore_v1.base_query import FieldFilter

from rag_scholar.services.firebase_auth import firebase_app
from rag_scholar.services.library import bucket, database


def finish(uid: str) -> None:
    db = database()
    request = db.collection("readerErasures").document(uid)
    row = request.get().to_dict()
    if not row or not row.get("requestedAt"):
        raise SystemExit("This account has no confirmed deletion request.")
    # Old ID tokens can remain usable for an hour. Keep the write block in place.
    if datetime.now(timezone.utc) - row["requestedAt"] < timedelta(hours=2):
        raise SystemExit("The request is still in its token-expiry window.")
    try:
        auth.delete_user(uid, app=firebase_app())
    except auth.UserNotFoundError:
        pass
    source_bucket = bucket()
    if source_bucket.exists():
        for blob in source_bucket.list_blobs(prefix=f"users/{uid}/"):
            try:
                blob.delete(if_generation_match=blob.generation)
            except NotFound:
                pass
    for root in ("users", "user_memory", "readerNotebooks", "studyWorkspaces"):
        db.recursive_delete(db.collection(root).document(uid))
    feedback = db.collection("feedback").where(filter=FieldFilter("user_id", "==", uid))
    for document in feedback.stream():
        document.reference.delete()
    request.delete()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("uid", help="Firebase UID from the readerErasures queue")
    finish(parser.parse_args().uid)
