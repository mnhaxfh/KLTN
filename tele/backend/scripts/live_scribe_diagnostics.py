"""Fake-data-only smoke diagnostics; never imported by application code."""

from collections import Counter
import json

from pydantic import TypeAdapter, ValidationError

from app.services.live_scribe.schema import FIELD_NAMES, LLMItem

CATEGORIES = (
    "invalid_json", "truncated_length_limited", "missing_key", "extra_key",
    "wrong_type", "bad_alias", "empty_response", "other",
)
ERROR_STATUSES = frozenset({
    "OK", "CANCELLED", "UNKNOWN", "INVALID_ARGUMENT", "DEADLINE_EXCEEDED", "NOT_FOUND",
    "ALREADY_EXISTS", "PERMISSION_DENIED", "UNAUTHENTICATED", "RESOURCE_EXHAUSTED",
    "FAILED_PRECONDITION", "ABORTED", "OUT_OF_RANGE", "UNIMPLEMENTED", "INTERNAL",
    "UNAVAILABLE", "DATA_LOSS",
})
ERROR_REASONS = frozenset({
    "API_KEY_INVALID", "API_KEY_SERVICE_BLOCKED", "API_KEY_HTTP_REFERRER_BLOCKED",
    "API_KEY_IP_ADDRESS_BLOCKED", "API_KEY_ANDROID_APP_BLOCKED", "API_KEY_IOS_APP_BLOCKED",
    "API_KEY_EXPIRED", "API_KEY_NOT_FOUND", "CONSUMER_INVALID", "CONSUMER_SUSPENDED",
    "BILLING_DISABLED", "SERVICE_DISABLED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
    "ACCESS_TOKEN_EXPIRED", "AUTHENTICATION_ERROR", "RATE_LIMIT_EXCEEDED", "QUOTA_EXCEEDED",
    "MODEL_NOT_FOUND", "MODEL_UNAVAILABLE", "SERVICE_UNAVAILABLE", "SECURITY_POLICY_VIOLATED",
})
USAGE_KEYS = ("promptTokenCount", "candidatesTokenCount", "thoughtsTokenCount", "totalTokenCount", "cachedContentTokenCount")


def usage_counts(body):
    """Retain only nonnegative integer counts; never text or thought signatures."""
    usage = body.get("usageMetadata") if isinstance(body, dict) else None
    if not isinstance(usage, dict):
        usage = body.get("usage") if isinstance(body, dict) else None
        if not isinstance(usage, dict):
            return {}
        result = {key: usage[key] for key in ("prompt_tokens", "completion_tokens", "total_tokens")
                  if type(usage.get(key)) is int and usage[key] >= 0}
        for parent, name in (("completion_tokens_details", "reasoning_tokens"),
                             ("prompt_tokens_details", "cached_tokens")):
            details = usage.get(parent)
            if isinstance(details, dict) and type(details.get(name)) is int and details[name] >= 0:
                result[name] = details[name]
        return result
    return {key: usage[key] for key in USAGE_KEYS
            if type(usage.get(key)) is int and usage[key] >= 0}


def categorical_error(body):
    """Allowlist fields AND enum values; never inspect message, metadata or headers."""
    error = body.get("error") if isinstance(body, dict) else None
    if not isinstance(error, dict):
        return {}
    result = {}
    status = error.get("status")
    if isinstance(status, str):
        result["status"] = status if status in ERROR_STATUSES else "UNRECOGNIZED"
    code = error.get("code")
    if type(code) is int and 100 <= code <= 599:
        result["code"] = code
    details = error.get("details")
    if isinstance(details, list):
        result["details"] = [{"reason": value if value in ERROR_REASONS else "UNRECOGNIZED"}
                             for item in details if isinstance(item, dict)
                             and isinstance(value := item.get("reason"), str)]
    return result


def classify_error(error_type, path):
    if error_type == "json_invalid":
        return "invalid_json"
    if error_type == "missing":
        return "missing_key"
    if error_type == "extra_forbidden":
        return "extra_key"
    if "sources" in path and error_type in {"string_pattern_mismatch", "literal_error"}:
        return "bad_alias"
    if error_type.endswith("_type"):
        return "wrong_type"
    return "other"


def diagnose(raw, exc=None, *, provider_code=None, length_limited=False, capture_raw=False, redact=(), issues=None, salvaged=False):
    """Paths/categories only; retain no Pydantic input values or error messages."""
    raw = raw if isinstance(raw, str) else ""
    errors = issues if issues is not None else (
        exc.errors(include_input=False, include_url=False) if isinstance(exc, ValidationError) else [])
    categories = {classify_error(error["type"], error["loc"]) for error in errors}
    if isinstance(exc, json.JSONDecodeError):
        categories.add("invalid_json")
    if length_limited or provider_code == "provider_incomplete":
        categories.add("truncated_length_limited")
    elif not raw.strip() or provider_code == "provider_empty_response":
        categories.add("empty_response")
    if not categories:
        categories.add("other")
    valid_fields, valid_nonempty, valid_items, invalid_fields = [], [], 0, []
    try:
        body = json.loads(raw)
    except ValueError:
        body = None
    fields = body.get("fields") if isinstance(body, dict) else None
    # Diagnose flat-field responses without accepting or rewriting them.
    if fields is None and isinstance(body, dict) and any(name in body for name in FIELD_NAMES):
        fields = body
    if isinstance(fields, dict):
        for name in FIELD_NAMES:
            try:
                items = TypeAdapter(list[LLMItem]).validate_python(fields.get(name), strict=True)
            except ValidationError:
                invalid_fields.append(name)
                if isinstance(fields.get(name), list):
                    for item in fields[name]:
                        try:
                            LLMItem.model_validate(item)
                        except ValidationError:
                            continue
                        valid_items += 1
            else:
                valid_fields.append(name)
                if items:
                    valid_nonempty.append(name)
                valid_items += len(items)
    result = {
        "categories": sorted(categories),
        "pydantic_error_paths": [".".join(map(str, error["loc"])) or "$" for error in errors],
        "valid_sibling_fields_discarded": [] if salvaged else valid_fields,
        "valid_nonempty_sibling_fields_discarded": [] if salvaged else valid_nonempty,
        "valid_items_discarded_by_response_validation": 0 if salvaged else valid_items,
        "schema_valid_items_salvaged": valid_items if salvaged else 0,
        "invalid_fields": invalid_fields,
        "single_invalid_field": len(invalid_fields) == 1,
    }
    if capture_raw:
        for secret in redact:
            if secret:
                raw = raw.replace(secret, "[redacted]")
        result["raw_response_excerpt"] = raw[:1500]
        result["raw_response_chars"] = len(raw)
    return result


class ResponseCapture:
    """HTTP hook owned only by an explicitly opted-in fake-data smoke process."""

    def __init__(self, *, capture_raw=False):
        self.raw = ""
        self.length_limited = False
        self.http_error = None
        self.usage = {}
        self.capture_raw = capture_raw

    async def response(self, response):
        self.usage = {}
        await response.aread()
        try:
            body = response.json()
        except ValueError:
            body = None
        self.usage = usage_counts(body)
        if not response.is_success:
            # Record only allowlisted categories, never error messages/bodies.
            self.http_error = {"http_status": response.status_code, "error": categorical_error(body)}
            return
        if not isinstance(body, dict):
            return
        if not self.capture_raw:
            return
        message = body.get("message")
        if isinstance(message, dict):
            self.raw = message.get("content") or ""
            self.length_limited = body.get("done_reason") == "length"
        else:
            candidates = body.get("candidates") or []
            if candidates and isinstance(candidates[0], dict):
                candidate = candidates[0]
                content = candidate.get("content")
                parts = content.get("parts", []) if isinstance(content, dict) else []
                self.raw = "".join(part["text"] for part in parts if isinstance(part, dict)
                                   and isinstance(part.get("text"), str) and not part.get("thought"))
                self.length_limited = candidate.get("finishReason") == "MAX_TOKENS"


def diagnosis_totals(attempts):
    counts = Counter({category: 0 for category in CATEGORIES})
    diagnosed = [attempt.diagnostic for attempt in attempts if attempt.diagnostic]
    for diagnostic in diagnosed:
        counts.update(diagnostic["categories"])
    return {
        "schema_error_category_counts": dict(counts),
        "category_count_definition": "Attempts with category; categories can overlap.",
        "valid_sibling_fields_discarded": sum(len(item["valid_sibling_fields_discarded"]) for item in diagnosed),
        "valid_nonempty_sibling_fields_discarded": sum(len(item["valid_nonempty_sibling_fields_discarded"]) for item in diagnosed),
        "valid_items_discarded_by_response_validation": sum(item["valid_items_discarded_by_response_validation"] for item in diagnosed),
        "single_invalid_field_attempts": sum(item["single_invalid_field"] for item in diagnosed),
        "valid_fields_discarded_in_single_invalid_field_attempts": sum(
            len(item["valid_sibling_fields_discarded"]) for item in diagnosed if item["single_invalid_field"]),
    }
