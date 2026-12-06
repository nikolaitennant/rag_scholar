"""Authentication routes for RAG Scholar API."""

from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, SecretStr

from ..config.settings import get_settings
from ..services.firebase_auth import get_current_user
from ..services.user_profile import UserProfileService

logger = structlog.get_logger()
router = APIRouter(tags=["authentication"])


class ModelPreferences(BaseModel):
    """User API settings model."""

    preferred_model: str = Field("gpt-4o-mini", max_length=100)
    temperature: float = Field(0.0, ge=0, le=2)
    max_tokens: int = Field(1000, ge=100, le=4000)
    timezone: str = "UTC"


class UserAPISettings(ModelPreferences):
    api_key: SecretStr | None = Field(None, max_length=1024)


class APISettingsStatus(ModelPreferences):
    has_api_key: bool = False
    local_model: bool = False
    shared_answers_available: bool = False


class UserProfileUpdate(BaseModel):
    """User profile update model."""

    bio: str | None = None
    research_interests: list[str] | None = None
    preferred_domains: list[str] | None = None
    profile_image: str | None = None


@router.get("/me")
async def get_current_user_info(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Get current user information with full profile."""
    settings = get_settings()
    user_service = UserProfileService(settings)

    logger.info("Fetching user profile", user_id=current_user["id"])

    # Get full user profile from Firestore
    profile_data = await user_service.get_user_profile(current_user["id"])

    logger.info(
        "Profile data retrieved from database",
        user_id=current_user["id"],
        has_stats=bool(profile_data.get("stats")),
        has_profile=bool(profile_data.get("profile")),
        achievements_count=len(profile_data.get("achievements", [])),
        total_points=profile_data.get("total_points", 0),
        has_profile_image=bool(profile_data.get("profile", {}).get("profile_image")),
    )

    # Log profile image details if present
    profile_image = profile_data.get("profile", {}).get("profile_image")
    if profile_image:
        logger.info(
            "Profile image found",
            user_id=current_user["id"],
            image_url_length=len(profile_image),
            is_base64=profile_image.startswith("data:image")
            if profile_image
            else False,
        )

    # Merge Firebase user data with profile data
    full_user = {
        "id": current_user["id"],
        "name": current_user.get("name", "Unknown"),
        "email": current_user.get("email", ""),
        "created_at": profile_data.get("created_at", ""),
        "is_active": True,
        "stats": profile_data.get("stats", {}),
        "profile": profile_data.get("profile", {}),
        "achievements": profile_data.get("achievements", []),
        "total_points": profile_data.get("total_points", 0),
    }

    logger.info("Returning user profile", user_id=current_user["id"])
    return full_user


@router.post("/grant-early-adopter")
async def grant_early_adopter(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Grant early adopter status to current user (temporary endpoint)."""
    settings = get_settings()
    user_service = UserProfileService(settings)

    success = await user_service.update_user_stats(
        current_user["id"], "is_early_adopter", 1
    )

    if success:
        return {
            "message": "Early adopter status granted!",
            "user_id": current_user["id"],
        }
    else:
        return {"error": "Failed to grant early adopter status"}


@router.get("/api-settings", response_model=APISettingsStatus)
async def get_api_settings(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> APISettingsStatus:
    settings = get_settings()
    values = await UserProfileService(settings).get_user_api_settings(
        current_user["id"]
    )
    return APISettingsStatus(
        **values,
        local_model=bool(settings.local_model_url),
        shared_answers_available=bool(settings.pilot_openai_key),
    )


@router.post("/api-settings")
async def update_api_settings(
    api_settings: UserAPISettings,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    try:
        values = api_settings.model_dump(exclude_unset=True)
        if "api_key" in values and values["api_key"]:
            values["api_key"] = values["api_key"].get_secret_value().strip()
        await UserProfileService(get_settings()).update_user_api_settings(
            current_user["id"], values
        )
    except ValueError:
        raise HTTPException(
            status_code=503, detail="Provider key storage is unavailable."
        )
    return {"message": "API settings saved"}


@router.put("/profile")
async def update_user_profile(
    profile_data: UserProfileUpdate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Update user profile information."""
    try:
        settings = get_settings()
        user_service = UserProfileService(settings)

        # Convert the profile data to dict and remove None values
        update_data = {
            k: v for k, v in profile_data.model_dump().items() if v is not None
        }

        logger.info(
            "Updating user profile",
            user_id=current_user["id"],
            fields_updated=list(update_data.keys()),
            has_profile_image="profile_image" in update_data,
        )

        if "profile_image" in update_data:
            logger.info(
                "Profile image being updated",
                user_id=current_user["id"],
                image_url_length=len(update_data["profile_image"])
                if update_data["profile_image"]
                else 0,
                is_base64=update_data["profile_image"].startswith("data:image")
                if update_data.get("profile_image")
                else False,
            )

        # Update user profile in Firestore
        success = await user_service.update_user_profile_data(
            current_user["id"], update_data
        )

        if success:
            logger.info("Profile updated successfully", user_id=current_user["id"])
            return {"message": "Profile updated successfully"}
        else:
            raise HTTPException(status_code=500, detail="Failed to update profile")

    except HTTPException:
        raise
    except Exception as e:
        logger.error(
            "Failed to update user profile", error=str(e), user_id=current_user["id"]
        )
        raise HTTPException(status_code=500, detail="Failed to update profile")
