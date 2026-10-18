import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_health_live_endpoint():
    """Verify GET /health/live returns HTTP 200 and liveness status without authentication."""
    response = client.get("/health/live")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "alive"
    assert data["service"] == "datapilot-analytics"
    # Ensure no internal environment secrets or configs are leaked
    assert "secret" not in data
    assert "token" not in data
    assert "database" not in data

def test_health_ready_endpoint():
    """Verify GET /health/ready returns HTTP 200 and readiness status with engine metadata."""
    response = client.get("/health/ready")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ready"
    assert data["service"] == "datapilot-analytics"
    assert "engine" in data
    assert "numpy" in data["engine"]
    assert "pandas" in data["engine"]
    assert "python" in data["engine"]
    # Ensure no internal secrets are exposed
    assert "secret" not in data
    assert "token" not in data
