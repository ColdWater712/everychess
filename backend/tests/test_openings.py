import pytest

from app import opening_explainer as ox
from app.openings import all_openings, build, by_slug, opening_facts, verdict

aio = pytest.mark.asyncio(loop_scope="session")

NAJDORF = "b90-sicilian-defense-najdorf-variation"
ENGLISH = "b90-sicilian-defense-najdorf-variation-english-attack"


def test_every_variation_is_built_and_unique():
    built = build()
    assert len(built) == len(all_openings()) > 3800
    assert len({o["slug"] for o in built}) == len(built)
    assert {o["eco"][0] for o in built} == set("ABCDE")


def test_parent_is_longest_prefix():
    assert by_slug()[ENGLISH]["parent"] == NAJDORF


def test_facts_name_the_defining_move():
    f = opening_facts(ENGLISH)
    assert f["defining_moves"] == ["Be3"] and f["first_defining_ply"] == 11
    assert f["parent"]["name"] == "Sicilian Defense: Najdorf Variation"
    assert f["side_to_move"] == "black"


def test_gambit_material_is_detected():
    slug = next(o["slug"] for o in all_openings() if o["name"] == "Queen's Gambit Accepted")
    f = opening_facts(slug)
    assert f["material_white_minus_black"] == -1 and f["gambit_in_name"]
    t = ox.template(f, "id")
    assert "gambit" in t.explanation and "Putih" in t.explanation


def test_template_numbers_moves():
    t = ox.template(opening_facts(ENGLISH), "en")
    assert "6. Be3" in t.summary and t.source == "template"
    assert ox.numbered(["Nf6", "Nc3"], 4) == "2... Nf6 3. Nc3"


def test_verification_rejects_invented_moves_and_numbers():
    f = opening_facts(ENGLISH)
    ok = {"summary": "Be3 prepares f3 and Qd2.", "explanation": "White develops and keeps Nd4 in the centre.", "lesson": "Castle long."}
    bad = {"summary": "Bg5 is the main line, played since 1950.", "explanation": "Black aims for h5.", "lesson": "x"}
    problems = ox.violations(f, bad)
    assert any("Bg5" in p for p in problems) and any("number" in p for p in problems)
    # f3 and Qd2 come from the sub-variations; Nd4 and its squares from the main moves
    assert [p for p in ox.violations(f, ok) if "f3" in p or "Qd2" in p or "Nd4" in p] == []


def test_verdict_words():
    assert verdict({"score_type": "cp", "score_value": 20}) == "equal"
    assert verdict({"score_type": "cp", "score_value": -90}) == "black is slightly better"
    assert verdict({"score_type": "mate", "score_value": 3}) == "white mates"


@aio
async def test_public_explanation_is_a_template_without_key(client):
    r = await client.get(f"/api/openings/{ENGLISH}/explanation", params={"lang": "id", "level": "beginner"})
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "template" and "Najdorf" in body["summary"]
    assert (await client.get("/api/openings/nope/explanation")).status_code == 404


@aio
async def test_generate_needs_sign_in(client):
    client.cookies.clear()
    r = await client.post(f"/api/openings/{ENGLISH}/explanation")
    assert r.status_code == 401
