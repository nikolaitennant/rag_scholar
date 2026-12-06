"""Exercise the normal API with throwaway accounts on the local Firebase emulators."""

import secrets
from pathlib import Path
from uuid import uuid4

import httpx

AUTH = "http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:"
API = "http://127.0.0.1:8000/api/v1"


def sign_in(action, email, password):
    response = httpx.post(
        AUTH + action,
        params={"key": "demo-api-key"},
        json={
            "email": email,
            "password": password,
            "returnSecureToken": True,
        },
    )
    response.raise_for_status()
    return {"Authorization": "Bearer " + response.json()["idToken"]}


def check():
    email = f"reader-{uuid4().hex}@example.test"
    password = secrets.token_urlsafe(20)
    owner = sign_in("signUp", email, password)
    other = sign_in(
        "signUp", f"reader-{uuid4().hex}@example.test", secrets.token_urlsafe(20)
    )
    with httpx.Client(base_url=API, headers=owner, timeout=100) as client:

        def ok(method, endpoint, **kwargs):
            response = client.request(method, endpoint, **kwargs)
            if not response.is_success:
                raise AssertionError(
                    f"{method} {endpoint}: {response.status_code} {response.text[:180]}"
                )
            return response.json()

        assert ok("GET", "/me")["email"] == email
        feedback = ok(
            "POST",
            "/feedback",
            json={"type": "general", "message": "Demo library check."},
        )
        assert ok("GET", "/feedback")[0]["id"] == feedback["feedback_id"]
        assert ok("GET", "/feedback", headers=other) == []
        assert "api_key" not in ok("GET", "/api-settings")
        data = (
            Path(__file__).parent / "fixtures" / "instrument-notes.pdf"
        ).read_bytes()
        files = {"file": ("Instrument notes.pdf", data, "application/pdf")}
        doc = ok("POST", "/documents/upload", files=files)["id"]
        assert ok("POST", "/documents/upload", files=files)["id"] == doc
        assert len(ok("GET", "/documents/")) == 1
        assert client.get(f"/documents/{doc}/file").content == data
        group = ok(
            "POST", "/classes/", json={"name": "Instruments", "domain_type": "science"}
        )["id"]
        ok("POST", f"/documents/{doc}/assign-class", json={"class_id": group})
        reply = ok(
            "POST",
            "/chat/chat",
            json={
                "query": "What calibration frequency does the Meridian instrument use?",
                "class_id": group,
            },
        )
        print("Model:", reply["response"], flush=True)
        assert "713" in reply["response"]
        assert reply["citations"] and reply["citations"][0]["document_id"] == doc
        assert reply["citations"][0]["page"] == 2
        assert "713" in reply["citations"][0]["preview"]
        chat = reply["session_id"]
        assert ok("GET", "/sessions")[0]["id"] == chat
        client.headers.update(sign_in("signInWithPassword", email, password))
        saved = ok("GET", f"/sessions/{chat}/messages")["messages"]
        assert [m["role"] for m in saved] == ["user", "assistant"]
        assert saved[1]["citations"] == reply["citations"]
        assert ok("GET", "/documents/")[0]["assigned_classes"] == [group]
        assert ok("GET", "/documents/", headers=other) == []
        assert ok("GET", "/sessions", headers=other) == []
        assert client.get(f"/documents/{doc}/file", headers=other).status_code == 404
        assert (
            client.get(f"/sessions/{chat}/messages", headers=other).status_code == 404
        )
        assert httpx.get(API + "/documents/").status_code == 401
        assert (
            ok("PUT", f"/documents/{doc}", json={"filename": "Field notes.txt"})[
                "filename"
            ]
            == "Field notes.txt"
        )
        ok("DELETE", f"/sessions/{chat}")
        ok("DELETE", f"/documents/{doc}")
        assert ok("GET", "/documents/") == [] and ok("GET", "/sessions") == []
    print(
        "PASS: sign-up, sign-in, upload and retry, class, real answer, citations, original, history, isolation, rename and deletion."
    )


if __name__ == "__main__":
    check()
