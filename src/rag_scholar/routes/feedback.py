"""Feedback routes for collecting user feedback."""

from datetime import datetime, timezone
from typing import Any, Literal

import structlog
from fastapi import APIRouter, Depends, HTTPException
from google.cloud.firestore_v1.base_query import FieldFilter
from pydantic import BaseModel, EmailStr, Field

from rag_scholar.services.firebase_auth import get_current_user
from rag_scholar.services.library import database

logger = structlog.get_logger()

router = APIRouter()


class FeedbackRequest(BaseModel):
    """Request model for feedback submission."""

    type: Literal["bug", "feature", "general"] = Field(description="Type of feedback")
    message: str = Field(min_length=1, max_length=5000, description="Feedback message")
    email: EmailStr | None = Field(
        default=None, description="Optional email for follow-up"
    )


class FeedbackResponse(BaseModel):
    """Response model for feedback submission."""

    success: bool
    message: str
    feedback_id: str | None = None


@router.post("/feedback", response_model=FeedbackResponse)
async def submit_feedback(
    feedback: FeedbackRequest, current_user: dict[str, Any] = Depends(get_current_user)
) -> FeedbackResponse:
    """
    Submit user feedback.

    Stores feedback in Firestore for review by administrators.
    """
    logger.info(
        "Received feedback submission",
        feedback_type=feedback.type,
        message_length=len(feedback.message),
        has_email=feedback.email is not None,
        user_id=current_user["id"],
    )

    try:
        # Prepare feedback document
        feedback_doc = {
            "type": feedback.type,
            "message": feedback.message,
            "email": feedback.email,
            "user_id": current_user["id"],
            "user_email": current_user.get("email"),
            "user_name": current_user.get("name"),
            "created_at": datetime.now(timezone.utc),
            "status": "new",  # new, in_progress, resolved
            "admin_notes": None,
            "resolved_at": None,
        }

        _, ref = database().collection("feedback").add(feedback_doc)
        feedback_id = ref.id

        return FeedbackResponse(
            success=True,
            message="Thank you for your feedback! We'll review it and get back to you if needed.",
            feedback_id=feedback_id,
        )

    except Exception as e:
        logger.error(
            "Failed to submit feedback",
            error=str(e),
            user_id=current_user["id"],
            feedback_type=feedback.type,
        )
        raise HTTPException(
            status_code=500, detail="Failed to submit feedback. Please try again."
        ) from e


@router.get("/feedback")
async def list_user_feedback(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """
    Get feedback submitted by the current user.

    Returns list of feedback submissions with their status.
    """
    try:
        query = (
            database()
            .collection("feedback")
            .where(filter=FieldFilter("user_id", "==", current_user["id"]))
        )
        submissions = []
        for doc in query.stream():
            data = doc.to_dict() or {}
            submissions.append(
                {
                    "id": doc.id,
                    **{
                        key: data.get(key)
                        for key in (
                            "type",
                            "message",
                            "email",
                            "status",
                            "created_at",
                            "resolved_at",
                        )
                    },
                }
            )
        return sorted(
            submissions, key=lambda row: str(row["created_at"]), reverse=True
        )[:50]

    except Exception as e:
        logger.error(
            "Failed to retrieve user feedback", error=str(e), user_id=current_user["id"]
        )
        raise HTTPException(
            status_code=500, detail="Failed to retrieve feedback."
        ) from e
