"""LLM clients for the explainer.

`get_llm()` picks a provider from the settings and returns None when none is configured;
the explainer then answers with templates. Every provider has the same shape:
`complete(system, user, schema)` returns the parsed JSON object, or None when the model
declined or stopped early. Errors (a rate limit, a timeout) are raised and the explainer
falls back to the template.
"""

import json
import logging
from typing import Any

from .config import get_settings

log = logging.getLogger("everychess.llm")


class ClaudeLLM:
    def __init__(self, api_key: str, model: str, effort: str):
        import anthropic

        self.model = model
        self.effort = effort
        self.client = anthropic.AsyncAnthropic(api_key=api_key, timeout=60.0, max_retries=2)
        self.last_usage: dict[str, int] | None = None

    async def complete(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any] | None:
        response = await self.client.beta.messages.create(
            model=self.model,
            max_tokens=4000,
            # The system prompt is identical on every call, so it is cached
            system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": user}],
            output_config={"effort": self.effort, "format": {"type": "json_schema", "schema": schema}},
            # If a safety classifier declines, the API retries on a fallback model in the same call
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
        u = response.usage
        self.last_usage = {
            "input": u.input_tokens,
            "output": u.output_tokens,
            "cache_read": getattr(u, "cache_read_input_tokens", 0) or 0,
        }
        if response.stop_reason == "refusal":
            log.warning("explainer refused (request %s)", response._request_id)
            return None
        if response.stop_reason == "max_tokens":
            log.warning("explainer hit max_tokens (request %s)", response._request_id)
            return None
        text = next((b.text for b in response.content if b.type == "text"), None)
        return json.loads(text) if text else None


class GeminiLLM:
    """Gemini API. Its free tier is enough for EveryChess at small scale.

    On the free tier Google may use the requests to improve its products. The requests
    hold only the move facts (FEN, moves, motifs), never account data.
    """

    def __init__(self, api_key: str, model: str, thinking: str):
        from google import genai
        from google.genai import types

        self.types = types
        self.model = model
        self.thinking = thinking
        # No SDK retries: on a rate limit the user gets the template at once, and the next request tries again
        self.client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=60_000, retry_options=types.HttpRetryOptions(attempts=1)),
        )
        self.last_usage: dict[str, int] | None = None

    async def complete(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any] | None:
        t = self.types
        response = await self.client.aio.models.generate_content(
            model=self.model,
            contents=user,
            config=t.GenerateContentConfig(
                system_instruction=system,
                # Thinking tokens count against this cap too
                max_output_tokens=4000,
                response_mime_type="application/json",
                response_json_schema=schema,
                thinking_config=t.ThinkingConfig(thinking_level=self.thinking),
            ),
        )
        u = response.usage_metadata
        if u:
            self.last_usage = {
                "input": u.prompt_token_count or 0,
                "output": (u.candidates_token_count or 0) + (u.thoughts_token_count or 0),
                "cache_read": u.cached_content_token_count or 0,
            }
        reason = response.candidates[0].finish_reason if response.candidates else None
        if reason != t.FinishReason.STOP:
            log.warning("gemini stopped with %s (block: %s)", reason, getattr(response.prompt_feedback, "block_reason", None))
            return None
        text = response.text
        return json.loads(text) if text else None


_llm: ClaudeLLM | GeminiLLM | None = None
_built = False


def get_llm() -> ClaudeLLM | GeminiLLM | None:
    global _llm, _built
    if _built:
        return _llm
    s = get_settings()
    provider = s.explainer_provider
    if provider == "auto":
        provider = "gemini" if s.gemini_api_key else "claude" if s.anthropic_api_key else "template"
    if provider == "gemini" and s.gemini_api_key:
        _llm = GeminiLLM(s.gemini_api_key, s.gemini_model, s.gemini_thinking)
    elif provider == "claude" and s.anthropic_api_key:
        _llm = ClaudeLLM(s.anthropic_api_key, s.explainer_model, s.explainer_effort)
    else:
        if provider not in ("template", "gemini", "claude"):
            log.warning("unknown EC_EXPLAINER_PROVIDER %r: using templates", provider)
        elif provider != "template":
            log.warning("EC_EXPLAINER_PROVIDER=%s but its API key is empty: using templates", provider)
        _llm = None
    _built = True
    return _llm
