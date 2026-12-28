from fastapi.testclient import TestClient

from app.aite import identity_matrix, invert_matrix, select_intervention, update_linucb_state
from app.aite_models import (
    CONTEXT_DIM,
    AiteConfig,
    AiteContextInput,
    AiteSelectRequest,
    AiteUpdateRequest,
    ArmBanditState,
    ArmDefinition,
)
from app.main import app

client = TestClient(app)

ALL_ARMS = [
    ArmDefinition(arm_id="simulator"),
    ArmDefinition(arm_id="flashcards"),
    ArmDefinition(arm_id="ai_tutor"),
    ArmDefinition(arm_id="game"),
    ArmDefinition(arm_id="tracer", requires_code=True),
    ArmDefinition(arm_id="solved_example", is_passive=True, max_mastery=0.65),
    ArmDefinition(arm_id="code_debug_complete", min_mastery=0.35, requires_code=True),
    ArmDefinition(arm_id="podcast", is_passive=True, requires_audio=True),
    ArmDefinition(arm_id="text_learning", is_passive=True),
    ArmDefinition(arm_id="feynman", min_mastery=0.55, requires_mic=True),
]


def test_hard_eligibility_vetoes_and_fatigue_never_overrides():
    req = AiteSelectRequest(
        user_id="u1",
        concept_id="arr-memory-indexing",
        context=AiteContextInput(
            mastery=0.20,
            concept_is_code=False,
            audio_capability=False,
            mic_capability=False,
            has_seen_concept=False,
            high_frustration=True,
            reading_fatigue=True,
            recent_arms=["simulator", "flashcards", "simulator", "simulator"],
        ),
        arms=ALL_ARMS,
    )
    res = select_intervention(req)
    # Ineligible arms must NEVER appear in eligible_arms regardless of zero fatigue penalty
    for vetoed in ("tracer", "code_debug_complete", "podcast", "feynman", "game", "text_learning", "simulator", "flashcards"):
        assert vetoed not in res.eligible_arms
    assert res.chosen_arm in res.eligible_arms


def test_cooldown_and_max_consecutive_passive_enforced():
    res = select_intervention(
        AiteSelectRequest(
            user_id="u1",
            concept_id="bfs-traversal",
            context=AiteContextInput(
                mastery=0.50,
                concept_is_code=True,
                has_audio_asset=True,
                recent_arms=["text_learning", "solved_example"],
            ),
            arms=ALL_ARMS,
        )
    )
    logs = {e.arm_id: e for e in res.eligibility_logs}
    assert logs["text_learning"].is_eligible is False
    assert logs["solved_example"].is_eligible is False
    assert logs["podcast"].is_eligible is False
    assert logs["podcast"].veto_reason == "max_consecutive_passive_2"
    assert res.chosen_arm not in ("text_learning", "solved_example", "podcast")


def test_tier0_deterministic_mastery_band_routing():
    low = select_intervention(
        AiteSelectRequest(
            user_id="u1",
            concept_id="c1",
            context=AiteContextInput(mastery=0.25, has_audio_asset=True),
            arms=ALL_ARMS,
        )
    )
    assert low.routing_mode == "deterministic_tier0"
    assert low.chosen_arm in ("text_learning", "podcast", "solved_example")

    mid = select_intervention(
        AiteSelectRequest(
            user_id="u1",
            concept_id="c1",
            context=AiteContextInput(mastery=0.55),
            arms=ALL_ARMS,
        )
    )
    assert mid.routing_mode == "deterministic_tier0"
    assert mid.chosen_arm in ("simulator", "ai_tutor", "game")


def test_warmup_is_per_arm_not_global_total():
    # Even if one arm has 50 observations, another eligible arm with 5 keeps us in Tier 1
    states = [
        ArmBanditState(arm_id="simulator", obs_count=50, reward_sum=30.0),
        ArmBanditState(arm_id="ai_tutor", obs_count=5, reward_sum=2.0),
    ]
    res = select_intervention(
        AiteSelectRequest(
            user_id="u1",
            concept_id="c1",
            context=AiteContextInput(mastery=0.50),
            arms=[ArmDefinition(arm_id="simulator"), ArmDefinition(arm_id="ai_tutor")],
            arm_states=states,
        )
    )
    assert res.routing_mode == "eps_greedy_tier1"
    assert res.tier_details["min_eligible_arm_obs"] == 5
    assert res.tier_details["max_eligible_arm_obs"] == 50


def test_tier2_linucb_runs_only_when_every_eligible_arm_warmed_up():
    states = [
        ArmBanditState(
            arm_id="simulator",
            obs_count=22,
            reward_sum=18.0,
            a_matrix=identity_matrix(CONTEXT_DIM),
            b_vector=[0.8] * CONTEXT_DIM,
        ),
        ArmBanditState(
            arm_id="ai_tutor",
            obs_count=20,
            reward_sum=6.0,
            a_matrix=identity_matrix(CONTEXT_DIM),
            b_vector=[0.1] * CONTEXT_DIM,
        ),
    ]
    res = select_intervention(
        AiteSelectRequest(
            user_id="u1",
            concept_id="c1",
            context=AiteContextInput(mastery=0.55),
            arms=[ArmDefinition(arm_id="simulator"), ArmDefinition(arm_id="ai_tutor")],
            arm_states=states,
        )
    )
    assert res.routing_mode == "linucb_tier2"
    assert res.chosen_arm == "simulator"
    assert len(res.context_x) == CONTEXT_DIM
    assert 0.0 < res.propensity <= 1.0


def test_fatigue_penalty_reduces_score_and_tie_breaks_to_lru():
    # Two identical Tier 2 arms except ai_tutor appeared twice recently -> simulator wins
    states = [
        ArmBanditState(arm_id="simulator", obs_count=20, a_matrix=identity_matrix(), b_vector=[0.5] * CONTEXT_DIM),
        ArmBanditState(arm_id="ai_tutor", obs_count=20, a_matrix=identity_matrix(), b_vector=[0.5] * CONTEXT_DIM),
    ]
    res = select_intervention(
        AiteSelectRequest(
            user_id="u1",
            concept_id="c1",
            context=AiteContextInput(
                mastery=0.55,
                recent_arms=["game", "flashcards", "ai_tutor", "ai_tutor"],
            ),
            arms=[ArmDefinition(arm_id="simulator"), ArmDefinition(arm_id="ai_tutor")],
            arm_states=states,
        )
    )
    assert res.fatigue_penalties["ai_tutor"] == 0.10
    assert res.fatigue_penalties["simulator"] == 0.0
    assert res.chosen_arm == "simulator"


def test_linucb_discounted_update_and_matrix_invert():
    eye = identity_matrix()
    assert invert_matrix(eye) == eye

    upd = update_linucb_state(
        AiteUpdateRequest(
            config=AiteConfig(discount_gamma=0.99),
            arm_id="simulator",
            context_x=[0.5, 0.0, 0.2, 0.0, 0.5, 1.0, 1.0, 0.1, 1.0, 0.25],
            reward=0.35,
            obs_count=20,
            reward_sum=10.0,
            a_matrix=eye,
            b_vector=[0.0] * CONTEXT_DIM,
        )
    )
    assert upd.obs_count == 21
    assert upd.reward_sum == 10.35
    assert upd.a_matrix[0][0] > 1.0
    assert upd.b_vector[0] > 0.0


def test_fastapi_aite_endpoints_require_auth(monkeypatch):
    monkeypatch.setenv("AURA_ENGINE_SECRET", "aite-secret")
    payload = {
        "user_id": "u1",
        "concept_id": "c1",
        "context": {"mastery": 0.5},
        "arms": [{"arm_id": "simulator"}, {"arm_id": "ai_tutor"}],
    }
    assert client.post("/internal/v1/aite/select", json=payload).status_code == 401
    ok = client.post(
        "/internal/v1/aite/select",
        headers={"Authorization": "Bearer aite-secret"},
        json=payload,
    )
    assert ok.status_code == 200
    assert ok.json()["chosen_arm"] in ("simulator", "ai_tutor")
