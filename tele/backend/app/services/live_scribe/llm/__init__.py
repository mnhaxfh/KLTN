"""HTTP adapters for the live scribe, without scheduling or clinical state."""

from .base import LLMClient, ProviderError, QuotaDeferred
from .gemini import GeminiLLM
from .ollama import OllamaLLM
from .openai_compatible import OpenAICompatibleLLM

__all__ = ["LLMClient", "ProviderError", "QuotaDeferred", "GeminiLLM", "OllamaLLM", "OpenAICompatibleLLM"]
