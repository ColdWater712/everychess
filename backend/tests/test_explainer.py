import chess
import pytest

from app.explainer import explain, template, violations
from app.facts import Eval, build_facts

aio = pytest.mark.asyncio(loop_scope="session")


def scholar():
    b = chess.Board()
    for san in ["e4", "e5", "Qh5", "Nc6", "Bc4"]:
        b.push_san(san)
    facts = build_facts(
        b, b.parse_san("Nf6"), Eval("cp", 30, "d8e7", ["d8e7", "g1f3"]), Eval("mate", 1, "h5f7", ["h5f7"]), "blunder", 48.0
    )
    return b, facts


GOOD = {
    "summary": "Nf6 is a blunder: it allows Qxf7#.",
    "explanation": "The knight attacks the queen on h5, but f7 is defended only by the king. Qe7 covers f7.",
    "better_move": "Qe7",
    "lesson": "Check your opponent's threats before making your own.",
    "motifs_used": ["allows_mate", "checkmate"],
}


class FakeLLM:
    model = "fake-model"

    def __init__(self, answers):
        self.answers = list(answers)
        self.calls = []

    async def complete(self, system, user, schema):
        self.calls.append(user)
        return self.answers.pop(0)


def test_good_answer_passes_verification():
    b, f = scholar()
    assert violations(b, f, GOOD) == []


def test_invented_move_and_motif_are_caught():
    b, f = scholar()
    bad = {**GOOD, "explanation": "After Nd4 there is a fork on c2.", "motifs_used": ["fork"]}
    problems = violations(b, f, bad)
    assert any("Nd4" in p for p in problems)
    assert any("motif fork" in p for p in problems)
    assert any("names a fork" in p for p in problems)


def test_wrong_better_move_is_caught():
    b, f = scholar()
    assert any("better_move" in p for p in violations(b, f, {**GOOD, "better_move": "g6"}))


@aio
async def test_retry_then_accept():
    b, f = scholar()
    llm = FakeLLM([{**GOOD, "explanation": "Nd4 wins."}, GOOD])
    e = await explain(llm, b, f, "en", "advanced")
    assert e.source == "ai" and e.better_move == "Qe7" and len(llm.calls) == 2
    assert "rejected because" in llm.calls[1]


@aio
async def test_two_failures_fall_back_to_template():
    b, f = scholar()
    bad = {**GOOD, "summary": "Kd2 was better."}
    e = await explain(FakeLLM([bad, bad]), b, f, "id", "beginner")
    assert e.source == "template"
    assert "blunder" in e.summary and "Qxf7#" in e.explanation


@aio
async def test_no_llm_uses_template():
    b, f = scholar()
    e = await explain(None, b, f, "en", "advanced")
    assert e.source == "template" and e.better_move == "Qe7"


def test_template_mentions_only_fact_moves():
    b, f = scholar()
    for lang in ("id", "en"):
        t = template(f, lang)
        out = {"summary": t.summary, "explanation": t.explanation, "better_move": t.better_move, "lesson": t.lesson, "motifs_used": []}
        assert violations(b, f, out) == []


class SystemSpy(FakeLLM):
    async def complete(self, system, user, schema):
        self.system = system
        return await super().complete(system, user, schema)


@aio
async def test_coach_persona_shapes_prompt_and_template():
    b, f = scholar()
    spy = SystemSpy([GOOD])
    await explain(spy, b, f, "en", "advanced", coach="attacker")
    assert "COACH PERSONA" in spy.system and "Rafa" in spy.system
    e = await explain(None, b, f, "id", "beginner", coach="defender")
    assert e.source == "template" and "Bima" in e.lesson
    e = await explain(None, b, f, "id", "beginner")
    assert "Bima" not in e.lesson
