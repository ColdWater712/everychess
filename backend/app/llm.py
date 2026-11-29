"""Claude client for the explainer. Returns None when no API key is configured."""

import json
import logging
from typing import Any

import anthropic

from .config import get_settings

log = logging.getLogger("everychess.llm")


class ClaudeLLM:
    def __init__(self, api_key: str, model: str, effort: str):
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


_llm: ClaudeLLM | None = None


def get_llm() -> ClaudeLLM | None:
    global _llm
    s = get_settings()
    if not s.anthropic_api_key:
        return None
    if _llm is None:
        _llm = ClaudeLLM(s.anthropic_api_key, s.explainer_model, s.explainer_effort)
    return _llm
