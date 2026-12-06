"""Health check endpoints."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from rag_scholar.config.settings import get_settings
from rag_scholar.services.library import database

router = APIRouter()
settings = get_settings()


class HealthResponse(BaseModel):
    """Health check response."""

    status: str
    version: str
    domain: str


@router.get("/", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Check service health."""
    return HealthResponse(
        status="healthy",
        version=settings.app_version,
        domain=settings.default_domain.value,
    )


@router.get("/ready")
def readiness_check() -> dict[str, bool]:
    try:
        database().collection("health").document("readiness").get(retry=None, timeout=3)
    except Exception as error:
        raise HTTPException(503, "Cannot reach the library database.") from error
    return {"ready": True}
