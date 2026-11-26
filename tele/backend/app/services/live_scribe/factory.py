"""Explicit, flag-gated provider construction; never invoked by legacy flows."""

from .config import ScribeConfig
from .llm.gemini import GeminiLLM
from .llm.ollama import OllamaLLM
from .llm.openai_compatible import OpenAICompatibleLLM


def create_provider(settings, *, client=None, url_resolver=None):
    primary = _create_primary(settings, client=client, url_resolver=url_resolver)
    if primary is None or not getattr(settings, "LLM_FALLBACK_ENABLED", False):
        return primary
    from .llm.failover import FailoverLLM
    fallback = create_fallback_provider(settings)
    return FailoverLLM(
        primary, fallback, primary_name=settings.SCRIBE_LLM_PROVIDER,
        fallback_name=settings.LLM_FALLBACK_PROVIDER,
        failure_threshold=getattr(settings, "LLM_FALLBACK_FAILURE_THRESHOLD", 2),
        probe_interval_sec=getattr(settings, "LLM_FALLBACK_PROBE_INTERVAL_SEC", 60.0),
        probe_successes=getattr(settings, "LLM_FALLBACK_PROBE_SUCCESSES", 2),
        probe_timeout_sec=getattr(settings, "LLM_FALLBACK_PROBE_TIMEOUT_SEC", 10.0),
        backoff_max_sec=getattr(settings, "LLM_FALLBACK_BACKOFF_MAX_SEC", 30.0),
        batch_size=getattr(settings, "SCRIBE_BATCH_SIZE", 4),
    )


def _create_primary(settings, *, client=None, url_resolver=None):
    """The caller owns the returned provider and closes it after its engines.

    No settings singleton, HTTP client, or Ollama resolver is imported/created
    when the feature is disabled. No automatic external-provider fallback.
    """
    if not settings.LIVE_SCRIBE_ENABLED:
        return None
    config = ScribeConfig.from_settings(settings)
    if config.provider == "gemini":
        return GeminiLLM(
            settings.SCRIBE_GEMINI_API_KEY, settings.SCRIBE_GEMINI_MODEL,
            timeout_sec=config.request_timeout_sec,
            allow_external=config.allow_external_llm, client=client,
        )

    if url_resolver is None:
        async def url_resolver():
            # Reuse Tele's existing host/Docker resolution only when requested.
            from app.utils.llama_client import get_llama_api_url
            return await get_llama_api_url()

    return OllamaLLM(
        settings.LLAMA_API_URL, settings.LLAMA_DEFAULT_MODEL,
        timeout_sec=config.request_timeout_sec, think=settings.LLAMA_EXTRACTION_THINK,
        client=client, url_resolver=url_resolver,
    )


def create_fallback_provider(settings, *, client=None):
    """Explicit construction only; create_provider never switches the primary.

    This slice supplies the adapter for a future failover controller/evaluator.
    Merely supplying fallback credentials never constructs a client or calls it.
    """
    if not settings.LIVE_SCRIBE_ENABLED or not getattr(settings, "LLM_FALLBACK_ENABLED", False):
        return None
    key = settings.FALLBACK_API_KEY
    if hasattr(key, "get_secret_value"):
        key = key.get_secret_value()
    return OpenAICompatibleLLM(
        settings.FALLBACK_BASE_URL, key, settings.FALLBACK_MODEL,
        provider=settings.LLM_FALLBACK_PROVIDER,
        timeout_sec=settings.SCRIBE_REQUEST_TIMEOUT_SEC,
        allow_external=settings.SCRIBE_ALLOW_EXTERNAL_LLM,
        response_format=getattr(settings, "FALLBACK_RESPONSE_FORMAT", "auto"),
        reasoning_effort=getattr(settings, "FALLBACK_REASONING_EFFORT", "low"),
        client=client,
    )
