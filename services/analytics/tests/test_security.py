import os
import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

SAMPLE_PAYLOAD = {
    "columns": [{"name": "val", "dataType": "numeric"}],
    "rows": [{"val": 10}, {"val": 20}]
}

def test_missing_auth_header_rejected(monkeypatch):
    """Requests to protected endpoints without X-Internal-Secret must be rejected with 401."""
    monkeypatch.setenv("ANALYTICS_INTERNAL_SECRET", "super-secret-key-12345")
    response = client.post("/api/v1/profile", json=SAMPLE_PAYLOAD)
    assert response.status_code == 401
    data = response.json()
    assert "Missing internal authentication secret header" in data["error"]
    assert "super-secret-key-12345" not in response.text

def test_invalid_auth_header_rejected(monkeypatch):
    """Requests with incorrect secret must be rejected with 401."""
    monkeypatch.setenv("ANALYTICS_INTERNAL_SECRET", "correct-secret-key-999")
    response = client.post(
        "/api/v1/profile",
        json=SAMPLE_PAYLOAD,
        headers={"X-Internal-Secret": "wrong-secret-key"}
    )
    assert response.status_code == 401
    data = response.json()
    assert "Invalid internal authentication secret" in data["error"]
    assert "correct-secret-key-999" not in response.text
    assert "wrong-secret-key" not in response.text

def test_unconfigured_secret_rejects_all(monkeypatch):
    """If ANALYTICS_INTERNAL_SECRET is unset, service fails secure and rejects all requests with 401."""
    monkeypatch.delenv("ANALYTICS_INTERNAL_SECRET", raising=False)
    monkeypatch.delenv("INTERNAL_SECRET", raising=False)
    response = client.post(
        "/api/v1/profile",
        json=SAMPLE_PAYLOAD,
        headers={"X-Internal-Secret": "some-secret"}
    )
    assert response.status_code == 401
    data = response.json()
    assert "Authentication configuration missing" in data["error"]

def test_valid_auth_header_accepted(monkeypatch):
    """Requests with matching secret pass authentication and return 200."""
    monkeypatch.setenv("ANALYTICS_INTERNAL_SECRET", "valid-cluster-token-2026")
    response = client.post(
        "/api/v1/profile",
        json=SAMPLE_PAYLOAD,
        headers={"X-Internal-Secret": "valid-cluster-token-2026"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert data["rowCount"] == 2
