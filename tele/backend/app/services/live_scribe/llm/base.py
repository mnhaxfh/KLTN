"""Provider protocol, safe errors, and shared response handling."""

import hashlib
import math
import time
from datetime import timezone
from email.utils import parsedate_to_datetime
from typing import Protocol

import httpx


class ProviderError(Exception):
    """A safe category only; provider bodies may contain confidential input."""

    def __init__(self, code: str, *, retryable: bool = False) -> None:
        super().__init__(code)
        self.code = code
        self.retryable = retryable


class QuotaDeferred(Exception):
    """A request was rate limited; the engine must retain input and reschedule."""

    def __init__(self, delay_seconds: float | None = None) -> None:
        super().__init__("provider_quota")
        self.delay_seconds = delay_seconds


class ProviderUnavailable(ProviderError):
    """Transient server failure; defer queued work rather than retry immediately."""

    def __init__(self, delay_seconds: float | None = None, *,
                 reason: str = "provider_unavailable", http_status: int | None = None) -> None:
        super().__init__("provider_unavailable")
        self.delay_seconds = delay_seconds
        self.reason = reason
        self.http_status = http_status


class StructuredOutputUnsupported(ProviderError):
    """Capability negotiation only; the next engine-owned attempt may use JSON mode."""

    def __init__(self) -> None:
        super().__init__("provider_schema_unsupported", retryable=True)


class LLMClient(Protocol):
    limiter_key: str
    model: str

    async def complete_json(self, system: str, user: str, json_schema: dict) -> str:
        """Make one HTTP attempt and return raw JSON text."""
        ...

    async def aclose(self) -> None:
        ...


def credential_fingerprint(provider: str, credential: str) -> str:
    """Use the same external credential budget across models and endpoints."""
    return f"{provider}:{hashlib.sha256(credential.encode('utf-8')).hexdigest()}"


def _nonnegative_finite(value) -> float | None:
    try:
        number = float(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return number if math.isfinite(number) and number >= 0 else None


def retry_delay(response: httpx.Response, *, now: float | None = None) -> float | None:
    """Parse safe scheduling data only, never retain an external error message."""
    delays = []
    header = response.headers.get("Retry-After")
    if header is not None:
        delay = _nonnegative_finite(header)
        if delay is None:
            try:
                at = parsedate_to_datetime(header)
                if at.tzinfo is None:
                    at = at.replace(tzinfo=timezone.utc)
                delay = max(0.0, at.timestamp() - (time.time() if now is None else now))
            except (ValueError, TypeError, OverflowError, OSError):
                delay = None
        if delay is not None:
            delays.append(delay)
    try:
        body = response.json()
    except ValueError:
        body = None
    error = body.get("error") if isinstance(body, dict) else None
    details = error.get("details") if isinstance(error, dict) else None
    for detail in details if isinstance(details, list) else []:
        if not isinstance(detail, dict) or not str(detail.get("@type", "")).endswith("/google.rpc.RetryInfo"):
            continue
        duration = detail.get("retryDelay")
        if isinstance(duration, str) and duration.endswith("s"):
            delay = _nonnegative_finite(duration[:-1])
        elif isinstance(duration, dict):
            seconds = _nonnegative_finite(duration.get("seconds", 0))
            nanos = _nonnegative_finite(duration.get("nanos", 0))
            delay = _nonnegative_finite(seconds + nanos / 1_000_000_000) if seconds is not None and nanos is not None else None
        else:
            delay = None
        if delay is not None:
            delays.append(delay)
    return max(delays) if delays else None


def _unsupported_schema(response: httpx.Response) -> bool:
    """Only a format-capability error can downgrade; invalid schemas must still fail."""
    if response.status_code not in (400, 422):
        return False
    try:
        body = response.json()
    except ValueError:
        return False
    error = body.get("error") if isinstance(body, dict) else None
    if not isinstance(error, dict):
        return False
    parameter = error.get("param")
    code = error.get("code")
    return (isinstance(parameter, str) and isinstance(code, str)
            and parameter in {"response_format", "response_format.type", "response_format.json_schema"}
            and code in {
                "unsupported_parameter", "unsupported_value", "unsupported_response_format",
                "json_schema_not_supported", "wrong_api_format",
            })


async def post_json(client: httpx.AsyncClient, url: str, *,
                    defer_transient_errors: bool = False,
                    detect_unsupported_schema: bool = False, **kwargs) -> dict:
    """Translate transport/status failures without exposing input or keys."""
    try:
        response = await client.post(url, **kwargs)
    except httpx.TimeoutException:
        if defer_transient_errors:
            raise ProviderUnavailable(reason="provider_timeout") from None
        raise ProviderError("provider_timeout", retryable=True) from None
    except httpx.RequestError:
        raise ProviderError("provider_transport", retryable=True) from None
    if response.status_code == 429:
        if defer_transient_errors:
            raise ProviderUnavailable(retry_delay(response), reason="provider_quota", http_status=429) from None
        raise QuotaDeferred(retry_delay(response)) from None
    if response.status_code in (500, 502, 503, 504):
        raise ProviderUnavailable(retry_delay(response), http_status=response.status_code) from None
    if detect_unsupported_schema and _unsupported_schema(response):
        raise StructuredOutputUnsupported() from None
    if not response.is_success:
        raise ProviderError(
            "provider_http_error",
            retryable=response.status_code in (408, 425) or response.status_code >= 500,
        ) from None
    try:
        body = response.json()
    except ValueError:
        raise ProviderError("provider_invalid_envelope", retryable=True) from None
    if not isinstance(body, dict):
        raise ProviderError("provider_invalid_envelope", retryable=True)
    return body
