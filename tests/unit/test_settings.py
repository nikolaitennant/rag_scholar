import pytest
from pydantic import ValidationError

from rag_scholar.config.settings import DomainType, Settings


def test_library_and_auth_can_start_without_a_provider_key(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    settings = Settings(_env_file=None)
    assert settings.app_name == "RAG Scholar"
    assert settings.default_domain == DomainType.GENERAL
    assert settings.openai_api_key is None


def test_partial_emulator_or_live_project_is_rejected(monkeypatch):
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    monkeypatch.delenv("FIRESTORE_EMULATOR_HOST", raising=False)
    with pytest.raises(ValidationError):
        Settings(google_cloud_project="demo-incomplete")
    monkeypatch.setenv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080")
    monkeypatch.setenv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:9199")
    with pytest.raises(ValidationError):
        Settings(google_cloud_project="live-project")
    assert (
        Settings(google_cloud_project="demo-test").google_cloud_project == "demo-test"
    )


def test_chat_temperature_and_chunk_limits():
    with pytest.raises(ValidationError):
        Settings(chat_temperature=3)
    with pytest.raises(ValidationError):
        Settings(chunk_size=5)


def test_shared_provider_requires_an_explicit_pilot_group():
    with pytest.raises(ValidationError, match="PILOT_READER_UIDS"):
        Settings(pilot_openai_key="test-only-placeholder", pilot_reader_uids=None)
    with pytest.raises(ValidationError):
        Settings(pilot_reader_uids={str(n) for n in range(6)})
    assert Settings(pilot_reader_uids=[]).pilot_reader_uids == frozenset()
    assert Settings(pilot_invite_only=True).pilot_reader_uids == frozenset()
