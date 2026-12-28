from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.mastery import apply_forgetting_decay, estimate_mastery
from app.models import MasteryEstimateRequest

client = TestClient(app)


def test_skipped_item_never_reduces_mastery():
    res = estimate_mastery(
        MasteryEstimateRequest(
            user_id="u1",
            concept_id="bfs-traversal",
            prior_prob=0.60,
            prior_evidence_count=2,
            current_status="learning",
            response_status="skipped",
            is_correct=None,
        )
    )
    assert res.posterior_prob == res.decayed_prior_prob == 0.60
    assert res.direction == "neutral"
    assert res.evidence_weight == 0.0
    assert res.status == "learning"


def test_difficulty_weights_order_correct_and_incorrect():
    easy_ok = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, difficulty="easy")
    )
    med_ok = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, difficulty="medium")
    )
    hard_ok = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, difficulty="hard")
    )
    assert easy_ok.posterior_prob < med_ok.posterior_prob < hard_ok.posterior_prob

    easy_bad = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.6, prior_evidence_count=1, is_correct=False, difficulty="easy")
    )
    hard_bad = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.6, prior_evidence_count=1, is_correct=False, difficulty="hard")
    )
    assert easy_bad.posterior_prob < hard_bad.posterior_prob


def test_hint_decay_distinguishes_nudge_vs_reveal():
    no_hint = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True)
    )
    nudge = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, hints_nudge_count=1)
    )
    reveal = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, hints_reveal_count=1)
    )
    assert no_hint.posterior_prob > nudge.posterior_prob > reveal.posterior_prob


def test_long_response_time_does_not_penalize():
    normal = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, response_time_ms=45000, expected_time_sec=60)
    )
    slow = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, response_time_ms=300000, expected_time_sec=60)
    )
    assert slow.posterior_prob == normal.posterior_prob
    assert slow.rapid_guess_flagged is False


def test_rapid_guess_damps_positive_update():
    normal = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, response_time_ms=30000, expected_time_sec=60)
    )
    rapid = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.4, prior_evidence_count=1, is_correct=True, response_time_ms=800, expected_time_sec=60)
    )
    assert rapid.rapid_guess_flagged is True
    assert rapid.posterior_prob < normal.posterior_prob


def test_confidence_never_changes_mastery_but_flags_calibration():
    base = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.6, prior_evidence_count=1, is_correct=False)
    )
    over = estimate_mastery(
        MasteryEstimateRequest(user_id="u1", concept_id="c1", prior_prob=0.6, prior_evidence_count=1, is_correct=False, confidence_pre=0.9)
    )
    assert base.posterior_prob == over.posterior_prob
    assert over.calibration_flag == "overconfident"


def test_forgetting_decay_moves_toward_asymptote():
    now = datetime(2026, 12, 25, tzinfo=timezone.utc)
    past = now - timedelta(days=30)
    decayed = apply_forgetting_decay(p0=0.90, elapsed_days=30, decay_lambda=0.05, p_inf=0.20)
    assert 0.20 < decayed < 0.90
    res = estimate_mastery(
        MasteryEstimateRequest(
            user_id="u1",
            concept_id="c1",
            prior_prob=0.90,
            prior_evidence_count=5,
            last_evidence_at=past,
            now=now,
            response_status="skipped",
            decay_lambda=0.05,
        )
    )
    assert res.decayed_prior_prob < 0.90


def test_85_percent_is_eligible_only_not_auto_confirmed():
    eligible = estimate_mastery(
        MasteryEstimateRequest(
            user_id="u1",
            concept_id="c1",
            prior_prob=0.80,
            prior_evidence_count=5,
            current_status="learning",
            is_correct=True,
            difficulty="hard",
        )
    )
    assert eligible.posterior_prob >= 0.85
    assert eligible.eligible_for_confirmation is True
    assert eligible.status == "eligible_for_confirmation"

    confirmed = estimate_mastery(
        MasteryEstimateRequest(
            user_id="u1",
            concept_id="c1",
            prior_prob=0.80,
            prior_evidence_count=5,
            current_status="eligible_for_confirmation",
            is_correct=True,
            difficulty="hard",
            is_confirmation_pass=True,
            retained_on_revision=True,
            hints_reveal_count=0,
        )
    )
    assert confirmed.status == "confirmed"


def test_fastapi_health_ready_and_mastery_endpoint(monkeypatch):
    r_health = client.get("/health")
    assert r_health.status_code == 200
    assert "x-correlation-id" in r_health.headers

    r_ready = client.get("/ready")
    assert r_ready.status_code == 200
    assert r_ready.json()["stateless"] is True

    monkeypatch.setenv("AURA_ENGINE_SECRET", "test-secret")
    denied = client.post("/internal/v1/mastery/estimate", json={"user_id": "u1", "concept_id": "c1", "is_correct": True})
    assert denied.status_code == 401

    ok = client.post(
        "/internal/v1/mastery/estimate",
        headers={"Authorization": "Bearer test-secret"},
        json={"user_id": "u1", "concept_id": "c1", "is_correct": True, "difficulty": "medium"},
    )
    assert ok.status_code == 200
    assert ok.json()["posterior_prob"] > 0.20
