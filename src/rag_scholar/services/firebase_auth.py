"""Firebase Auth integration for RAG Scholar."""

import asyncio
from typing import Any

import firebase_admin
import structlog
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth

from rag_scholar.config.settings import get_settings
from rag_scholar.services.library import database

logger = structlog.get_logger()

# Security scheme for dependency injection
security = HTTPBearer(auto_error=False)


def firebase_app() -> firebase_admin.App:
    try:
        return firebase_admin.get_app()
    except ValueError:
        return firebase_admin.initialize_app(
            options={"projectId": get_settings().google_cloud_project}
        )


async def verify_firebase_token(id_token: str) -> dict[str, Any] | None:
    """Verify Firebase ID token and return user info."""
    try:
        decoded_token = auth.verify_id_token(id_token, app=firebase_app())
        return {
            "id": decoded_token.get("uid"),
            "email": decoded_token.get("email"),
            "name": decoded_token.get("name", decoded_token.get("email", "Unknown")),
            "firebase_uid": decoded_token.get("uid"),
        }
    except Exception as e:
        logger.info("Firebase token rejected", error_type=type(e).__name__)
        return None


async def get_firebase_user(uid: str) -> dict[str, Any] | None:
    """Get Firebase user by UID."""
    try:
        user = auth.get_user(uid, app=firebase_app())
        return {
            "id": user.uid,
            "email": user.email,
            "name": user.display_name or user.email or "Unknown",
            "firebase_uid": user.uid,
        }
    except Exception as e:
        logger.error("Failed to get Firebase user", uid=uid, error=str(e))
        return None


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict[str, Any]:
    """FastAPI dependency to get current authenticated user from Firebase token."""
    if not credentials:
        raise HTTPException(status_code=401, detail="Authorization header required")

    # Extract token from "Bearer <token>" format
    token = credentials.credentials

    user_info = await verify_firebase_token(token)
    if not user_info:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    members = get_settings().pilot_reader_uids
    if members is not None and user_info["id"] not in members:
        raise HTTPException(
            403, "This account has not been invited to the RAG Scholar pilot."
        )
    erasure = database().collection("readerErasures").document(user_info["id"])
    if (await asyncio.to_thread(erasure.get)).exists:
        raise HTTPException(401, "This account is being deleted.")
    return user_info
