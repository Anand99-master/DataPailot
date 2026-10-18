import os
import secrets
from fastapi import Header, HTTPException, status

# Header used for internal service-to-service authentication
INTERNAL_SECRET_HEADER = "X-Internal-Secret"

def get_configured_secret() -> str | None:
    """
    Retrieve internal secret from environment configuration.
    Never falls back to a hardcoded default.
    """
    secret = os.environ.get("ANALYTICS_INTERNAL_SECRET") or os.environ.get("INTERNAL_SECRET")
    if secret:
        secret = secret.strip()
    return secret if secret else None

def verify_internal_secret(x_internal_secret: str | None = Header(None, alias=INTERNAL_SECRET_HEADER)) -> bool:
    """
    FastAPI dependency that enforces constant-time shared secret verification.
    Rejects missing, empty, or invalid secrets with HTTP 401.
    Never logs or leaks the secret value.
    """
    configured_secret = get_configured_secret()

    # Reject if no secret is configured in the environment (fail-secure, no hardcoded fallback)
    if not configured_secret:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication configuration missing on analytics service.",
            headers={"WWW-Authenticate": "InternalSecret"}
        )

    # Reject if request omitted the header
    if not x_internal_secret:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing internal authentication secret header.",
            headers={"WWW-Authenticate": "InternalSecret"}
        )

    # Constant-time comparison to prevent timing attacks
    is_valid = secrets.compare_digest(
        x_internal_secret.encode("utf-8"),
        configured_secret.encode("utf-8")
    )

    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal authentication secret.",
            headers={"WWW-Authenticate": "InternalSecret"}
        )

    return True
