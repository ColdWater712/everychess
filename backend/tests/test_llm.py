import json
from types import SimpleNamespace

import pytest

from app import llm as llm_mod
from app.config import Settings
from app.llm import ClaudeLLM, GeminiLLM, get_llm

aio = pytest.mark.asyncio(loop_scope="session")


def pick(monkeypatch, **env):
    monkeypatch.setattr(llm_mod, "get_settings", lambda: Settings(**env))
    monkeypatch.setattr(llm_mod, "_llm", None)
    monkeypatch.setattr(llm_mod, "_built", False)
    return get_llm()


def test_auto_prefers_gemini(monkeypatch):
    got = pick(monkeypatch, gemini_api_key="g", anthropic_api_key="a")
    assert isinstance(got, GeminiLLM) and got.model == "gemini-3.6-flash"


def test_auto_falls_back_to_claude_then_template(monkeypatch):
    assert isinstance(pick(monkeypatch, anthropic_api_key="a"), ClaudeLLM)
    assert pick(monkeypatch) is None


def test_explicit_provider_without_key_is_template(monkeypatch):
    assert pick(monkeypatch, explainer_provider="claude", gemini_api_key="g") is None
    assert pick(monkeypatch, explainer_provider="template", gemini_api_key="g") is None


class FakeModels:
    def __init__(self, response):
        self.response = response
        self.kwargs = None

    async def generate_content(self, **kwargs):
        self.kwargs = kwargs
        return self.response


def gemini_with(response):
    g = GeminiLLM("key", "gemini-3.6-flash", "low")
    models = FakeModels(response)
    g.client = SimpleNamespace(aio=SimpleNamespace(models=models))
    return g, models


def reply(text, reason):
    usage = SimpleNamespace(prompt_token_count=900, candidates_token_count=120, thoughts_token_count=40, cached_content_token_count=0)
    return SimpleNamespace(text=text, candidates=[SimpleNamespace(finish_reason=reason)], usage_metadata=usage, prompt_feedback=None)


@aio
async def test_gemini_parses_json_and_sends_schema():
    out = {"summary": "s", "explanation": "e", "better_move": None, "lesson": "l", "motifs_used": []}
    g, models = gemini_with(reply(json.dumps(out), g_types().FinishReason.STOP))
    schema = {"type": "object"}
    assert await g.complete("SYS", "USER", schema) == out
    cfg = models.kwargs["config"]
    assert models.kwargs["contents"] == "USER" and cfg.system_instruction == "SYS"
    assert cfg.response_json_schema == schema and cfg.response_mime_type == "application/json"
    assert g.last_usage == {"input": 900, "output": 160, "cache_read": 0}


@aio
async def test_gemini_incomplete_answer_is_none():
    g, _ = gemini_with(reply('{"summary": "s', g_types().FinishReason.MAX_TOKENS))
    assert await g.complete("SYS", "USER", {}) is None


def g_types():
    from google.genai import types

    return types
