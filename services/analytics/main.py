import sys
import time
from contextlib import asynccontextmanager
from typing import Any, Dict

import numpy as np
import pandas as pd
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from core.models import ProfileRequest, ProfileResponse
from core.profiler import profile_dataset
from core.security import verify_internal_secret

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Verify core numerical libraries upon startup
    test_arr = np.array([1.0, 2.0, 3.0])
    test_df = pd.DataFrame({"v": test_arr})
    if float(test_df["v"].mean()) != 2.0:
        raise RuntimeError("Numerical library verification failed during startup.")
    yield

app = FastAPI(
    title="DataPilot Analytics Microservice",
    description="Deterministic statistical profiling and analytical calculations engine powered by FastAPI, NumPy, and pandas.",
    version="1.0.0",
    docs_url=None,       # Disable automatic OpenAPI docs in production for security
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan
)

# Custom validation error handler returning clear, structured JSON
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    errors = []
    sanitized_details = []
    for err in exc.errors():
        field_loc = " -> ".join(str(loc) for loc in err.get("loc", []))
        msg = str(err.get("msg", "Invalid value"))
        errors.append(f"{field_loc}: {msg}")
        sanitized_details.append({
            "type": str(err.get("type", "")),
            "loc": [str(l) for l in err.get("loc", ())],
            "msg": msg
        })
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "success": False,
            "error": "Validation Error",
            "message": "; ".join(errors),
            "details": sanitized_details
        }
    )

@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "error": exc.detail,
            "statusCode": exc.status_code
        },
        headers=getattr(exc, "headers", None)
    )

# ==============================================================================
# Health & Readiness Endpoints (Unauthenticated, Minimal Information)
# ==============================================================================

@app.get("/health/live")
async def health_live() -> Dict[str, Any]:
    """
    Liveness check confirming that the process is alive and responsive.
    Does not expose sensitive system configurations.
    """
    return {
        "status": "alive",
        "service": "datapilot-analytics"
    }

@app.get("/health/ready")
async def health_ready() -> Dict[str, Any]:
    """
    Readiness check confirming that numerical libraries (numpy, pandas)
    are functional and ready to accept analytical workloads.
    """
    try:
        # Perform quick arithmetic check with numpy and pandas
        arr = np.array([10.0, 20.0, 30.0], dtype=np.float64)
        mean_val = float(arr.mean())
        if mean_val != 20.0:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"status": "not_ready", "error": "Numerical engine validation failure."}
            )

        return {
            "status": "ready",
            "service": "datapilot-analytics",
            "engine": {
                "python": f"{sys.version_info.major}.{sys.version_info.minor}",
                "numpy": np.__version__,
                "pandas": pd.__version__
            }
        }
    except Exception as e:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "not_ready", "error": str(e)}
        )

# ==============================================================================
# Analytics Endpoints (Protected by Internal Shared Secret Authentication)
# ==============================================================================

@app.post(
    "/api/v1/profile",
    response_model=ProfileResponse,
    dependencies=[Depends(verify_internal_secret)]
)
async def api_profile_dataset(request: ProfileRequest) -> ProfileResponse:
    """
    Deterministically profiles a dataset using pandas and NumPy.
    Protected by constant-time internal shared secret authentication.
    """
    try:
        return profile_dataset(request)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Profiling calculation error: {str(e)}"
        )
