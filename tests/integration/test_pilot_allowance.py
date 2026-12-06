import json
import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from rag_scholar.config.settings import get_settings
from rag_scholar.services import library
from rag_scholar.services.grounding import reserve_pilot_answer


@pytest.mark.skipif(
    os.getenv("FIRESTORE_EMULATOR_HOST") != "127.0.0.1:18080"
    or os.getenv("GOOGLE_CLOUD_PROJECT") != "demo-rag-scholar",
    reason="Requires the local Firestore emulator",
)
def test_concurrent_reservations_enforce_both_allowances(monkeypatch):
    # A fresh emulator project keeps this test independent of a reader's usage.
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "demo-quota-" + uuid4().hex[:12])
    monkeypatch.setenv("PILOT_MONTHLY_ANSWERS", "2")
    monkeypatch.setenv("PILOT_PER_READER_DAILY_ANSWERS", "1")
    get_settings.cache_clear()
    library.database.cache_clear()
    try:
        reserve_pilot_answer("first-reader")
        with pytest.raises(HTTPException, match="today"):
            reserve_pilot_answer("first-reader")

        def try_last_slot(uid):
            try:
                reserve_pilot_answer(uid)
                return 200
            except HTTPException as exc:
                return exc.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(
                pool.map(try_last_slot, ["second-reader", "third-reader"])
            ) == [200, 429]
    finally:
        library.database.cache_clear()
        get_settings.cache_clear()


@pytest.mark.skipif(
    os.getenv("FIREBASE_AUTH_EMULATOR_HOST") != "127.0.0.1:19099"
    or os.getenv("GOOGLE_CLOUD_PROJECT") != "demo-rag-scholar",
    reason="Requires the local Firebase Auth emulator",
)
def test_signed_in_readers_must_be_invited_before_opening_the_library(monkeypatch):
    from rag_scholar.main import app

    signup = httpx.post(
        "http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signUp",
        params={"key": "demo-api-key"},
        json={"returnSecureToken": True},
    )
    signup.raise_for_status()
    identity = signup.json()
    signed_in = {"Authorization": "Bearer " + identity["idToken"]}
    with TestClient(app) as client:
        try:
            monkeypatch.setenv("PILOT_READER_UIDS", "[]")
            get_settings.cache_clear()
            assert (
                client.get("/api/v1/documents/", headers=signed_in).status_code == 403
            )
            assert client.get("/api/v1/feedback", headers=signed_in).status_code == 403
            monkeypatch.setenv("PILOT_READER_UIDS", json.dumps([identity["localId"]]))
            get_settings.cache_clear()
            assert client.get("/api/v1/documents/", headers=signed_in).json() == []
        finally:
            get_settings.cache_clear()
