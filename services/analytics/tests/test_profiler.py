import os
import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Secret": "test-analytics-secret"}

@pytest.fixture(autouse=True)
def set_env_secret(monkeypatch):
    monkeypatch.setenv("ANALYTICS_INTERNAL_SECRET", "test-analytics-secret")

def test_standard_numeric_profiling():
    """Verify deterministic statistics calculation on standard numbers."""
    payload = {
        "datasetId": "test_standard",
        "columns": [
            {"name": "score", "dataType": "numeric"}
        ],
        "rows": [
            {"score": 10},
            {"score": 20},
            {"score": 30},
            {"score": 40},
            {"score": 50}
        ],
        "options": {
            "detectOutliers": True,
            "calculateCorrelations": False
        }
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    assert data["success"] is True
    assert data["rowCount"] == 5
    assert data["columnCount"] == 1

    score_metric = data["columns"]["score"]["numericMetrics"]
    assert score_metric["count"] == 5
    assert score_metric["nonNullCount"] == 5
    assert score_metric["nullCount"] == 0
    assert score_metric["mean"] == 30.0
    assert score_metric["median"] == 30.0
    assert score_metric["min"] == 10.0
    assert score_metric["max"] == 50.0

    # Sample standard deviation (ddof=1) of [10, 20, 30, 40, 50] is sqrt(250) ≈ 15.811388
    assert round(score_metric["stdDev"], 2) == 15.81
    assert score_metric["variance"] == 250.0
    assert score_metric["q25"] == 20.0
    assert score_metric["q75"] == 40.0
    assert score_metric["iqr"] == 20.0
    assert score_metric["outlierCount"] == 0

def test_null_and_missing_values():
    """Verify handling of nulls, missing keys, and empty strings."""
    payload = {
        "columns": [
            {"name": "val", "dataType": "numeric"},
            {"name": "cat", "dataType": "text"}
        ],
        "rows": [
            {"val": 100, "cat": "A"},
            {"val": None, "cat": None},
            {"val": 200, "cat": "B"},
            {"cat": "C"}  # Missing "val"
        ]
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    val_metric = data["columns"]["val"]["numericMetrics"]
    assert val_metric["count"] == 4
    assert val_metric["nonNullCount"] == 2
    assert val_metric["nullCount"] == 2
    assert val_metric["mean"] == 150.0

    cat_col = data["columns"]["cat"]
    assert cat_col["totalCount"] == 4
    assert cat_col["nonNullCount"] == 3
    assert cat_col["nullCount"] == 1

def test_empty_dataset():
    """Verify profiling empty dataset (0 rows) does not crash and returns null statistics."""
    payload = {
        "columns": [
            {"name": "amount", "dataType": "numeric"},
            {"name": "description", "dataType": "text"}
        ],
        "rows": []
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    assert data["rowCount"] == 0
    assert data["columnCount"] == 2
    amt_metrics = data["columns"]["amount"]["numericMetrics"]
    assert amt_metrics["count"] == 0
    assert amt_metrics["nonNullCount"] == 0
    assert amt_metrics["nullCount"] == 0
    assert amt_metrics["mean"] is None
    assert amt_metrics["stdDev"] is None

def test_constant_numeric_columns():
    """Verify constant numeric column has 0 variance/std and no outliers."""
    payload = {
        "columns": [{"name": "const_val", "dataType": "numeric"}],
        "rows": [{"const_val": 42} for _ in range(10)]
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    m = data["columns"]["const_val"]["numericMetrics"]
    assert m["mean"] == 42.0
    assert m["median"] == 42.0
    assert m["min"] == 42.0
    assert m["max"] == 42.0
    assert m["stdDev"] == 0.0
    assert m["variance"] == 0.0
    assert m["outlierCount"] == 0
    assert m["skewness"] is None  # Skewness undefined for zero variance
    assert m["kurtosis"] is None  # Kurtosis undefined for zero variance

def test_invalid_mixed_types_coerced():
    """Verify non-numeric values in numeric columns are safely coerced to null without crashing."""
    payload = {
        "columns": [{"name": "price", "dataType": "numeric"}],
        "rows": [
            {"price": 10.5},
            {"price": "invalid_string"},
            {"price": "20.5"},
            {"price": True}  # Boolean coerced
        ]
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()
    m = data["columns"]["price"]["numericMetrics"]
    assert m["count"] == 4
    # "invalid_string" becomes null, valid numbers calculated
    assert m["nullCount"] >= 1

def test_outlier_detection_iqr():
    """Verify IQR Tukey fences correctly detect clear numerical outliers."""
    # Normal distribution around 10-50, with extreme outlier 1000
    payload = {
        "columns": [{"name": "x", "dataType": "numeric"}],
        "rows": [
            {"x": 10}, {"x": 12}, {"x": 14}, {"x": 15},
            {"x": 16}, {"x": 18}, {"x": 20}, {"x": 22},
            {"x": 1000}  # Clear extreme outlier
        ],
        "options": {"detectOutliers": True, "outlierIqrMultiplier": 1.5}
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    m = data["columns"]["x"]["numericMetrics"]
    assert m["outlierCount"] == 1
    assert m["upperOutlierBound"] is not None
    assert 1000 > m["upperOutlierBound"]

def test_correlation_matrix():
    """Verify Pearson correlation calculation between multiple numeric columns."""
    payload = {
        "columns": [
            {"name": "x", "dataType": "numeric"},
            {"name": "y_pos", "dataType": "numeric"},
            {"name": "y_neg", "dataType": "numeric"},
            {"name": "y_const", "dataType": "numeric"}
        ],
        "rows": [
            {"x": 1, "y_pos": 10, "y_neg": 100, "y_const": 5},
            {"x": 2, "y_pos": 20, "y_neg": 80,  "y_const": 5},
            {"x": 3, "y_pos": 30, "y_neg": 60,  "y_const": 5},
            {"x": 4, "y_pos": 40, "y_neg": 40,  "y_const": 5},
            {"x": 5, "y_pos": 50, "y_neg": 20,  "y_const": 5}
        ],
        "options": {"calculateCorrelations": True}
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    corr = data["correlations"]
    assert corr is not None
    # Perfect positive correlation
    assert round(corr["x"]["y_pos"], 2) == 1.0
    # Perfect negative correlation
    assert round(corr["x"]["y_neg"], 2) == -1.0
    # Constant column has zero variance -> correlation is null
    assert corr["x"]["y_const"] is None

def test_validation_errors_malformed_payload():
    """Verify that requests missing required fields or violating schema return 422."""
    # Missing 'columns'
    response = client.post("/api/v1/profile", json={"rows": []}, headers=AUTH_HEADERS)
    assert response.status_code == 422
    data = response.json()
    assert data["success"] is False
    assert "columns" in data["message"]

    # Duplicate column names
    dup_payload = {
        "columns": [
            {"name": "col_a", "dataType": "numeric"},
            {"name": "col_a", "dataType": "text"}
        ],
        "rows": []
    }
    response2 = client.post("/api/v1/profile", json=dup_payload, headers=AUTH_HEADERS)
    assert response2.status_code == 422
    assert "Duplicate column names" in response2.json()["message"]

def test_non_finite_numeric_values():
    """Verify non-finite numeric values (inf, -inf, nan) are safely handled and converted to null."""
    payload = {
        "columns": [{"name": "num", "dataType": "numeric"}],
        "rows": [
            {"num": 10.0},
            {"num": float("inf")},
            {"num": float("-inf")},
            {"num": float("nan")},
            {"num": 30.0}
        ]
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()
    metrics = data["columns"]["num"]["numericMetrics"]
    assert metrics["count"] == 5
    assert metrics["nonNullCount"] == 2
    assert metrics["nullCount"] == 3
    assert metrics["mean"] == 20.0
    assert metrics["min"] == 10.0
    assert metrics["max"] == 30.0

def test_single_sample_and_all_null():
    """Verify single-sample column (variance undefined) and all-null column handling."""
    payload = {
        "columns": [
            {"name": "single", "dataType": "numeric"},
            {"name": "all_null", "dataType": "numeric"}
        ],
        "rows": [
            {"single": 42.0, "all_null": None}
        ]
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    single_m = data["columns"]["single"]["numericMetrics"]
    assert single_m["count"] == 1
    assert single_m["nonNullCount"] == 1
    assert single_m["mean"] == 42.0
    assert single_m["stdDev"] is None  # Sample std dev requires n >= 2
    assert single_m["variance"] is None
    assert single_m["skewness"] is None
    assert single_m["kurtosis"] is None

    null_m = data["columns"]["all_null"]["numericMetrics"]
    assert null_m["count"] == 1
    assert null_m["nonNullCount"] == 0
    assert null_m["nullCount"] == 1
    assert null_m["mean"] is None

def test_resource_limits_exceeded(monkeypatch):
    """Verify exceeding configured row or column limits returns 422."""
    monkeypatch.setattr("core.models.MAX_COLUMNS", 3)
    payload = {
        "columns": [
            {"name": f"col_{i}", "dataType": "text"} for i in range(5)
        ],
        "rows": []
    }
    response = client.post("/api/v1/profile", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 422
    assert "maximum allowed columns" in response.json()["message"]

