from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.diagnostics import compute_mastery_confidence, evaluate_diagnostics
from app.diagnostics_models import (
    DiagnosticEvaluateRequest,
    PrerequisiteStateInput,
    ProbeEvidenceItem,
)
from app.main import app

client = TestClient(app)
NOW = datetime(2026, 12, 25, tzinfo=timezone.utc)
FRESH = NOW - timedelta(days=2)
STALE = NOW - timedelta(days=30)


def test_mastery_only_low_score_never_confirms_gap():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.45,
            target_evidence_count=3,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.30,
                    evidence_count=2,
                    last_evidence_at=FRESH,
                    probes=[],
                )
            ],
        )
    )
    assert res.outcome == "inconclusive"
    assert res.confirmed_gap_concept_ids == []
    assert "queue-operations" in res.recommended_probe_concept_ids


def test_two_near_identical_probes_do_not_count_as_independent():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.40,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.40,
                    evidence_count=2,
                    last_evidence_at=FRESH,
                    probes=[
                        ProbeEvidenceItem(
                            question_id="q1",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="queue-operations:recall",
                        ),
                        ProbeEvidenceItem(
                            question_id="q2",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="queue-operations:recall",
                        ),
                    ],
                )
            ],
        )
    )
    pd = res.prerequisite_diagnoses[0]
    assert pd.raw_probe_count == 2
    assert pd.independent_probe_count == 1
    assert res.outcome == "inconclusive"
    assert res.confirmed_gap_concept_ids == []


def test_stale_mastery_requires_fresh_probe_not_confirmed_gap():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.50,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.40,
                    evidence_count=5,
                    last_evidence_at=STALE,
                    probes=[],
                )
            ],
        )
    )
    pd = res.prerequisite_diagnoses[0]
    assert pd.is_stale is True
    assert pd.needs_fresh_probe is True
    assert pd.status == "needs_probe"
    assert res.outcome == "inconclusive"


def test_multiple_prerequisites_diagnosed_independently():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.45,
            target_evidence_count=4,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.40,
                    evidence_count=4,
                    last_evidence_at=FRESH,
                    probes=[
                        ProbeEvidenceItem(
                            question_id="q1",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="q-grp-1",
                        ),
                        ProbeEvidenceItem(
                            question_id="q2",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="q-grp-2",
                        ),
                    ],
                ),
                PrerequisiteStateInput(
                    concept_id="graph-representations",
                    mastery_prob=0.82,
                    evidence_count=10,
                    last_evidence_at=FRESH,
                    probes=[],
                ),
            ],
        )
    )
    assert res.outcome == "prerequisite_gap"
    assert res.confirmed_gap_concept_ids == ["queue-operations"]
    by_id = {p.concept_id: p for p in res.prerequisite_diagnoses}
    assert by_id["queue-operations"].status == "confirmed_gap"
    assert by_id["graph-representations"].status == "mastered"


def test_conflicting_evidence_returns_inconclusive():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.50,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.55,
                    evidence_count=4,
                    last_evidence_at=FRESH,
                    probes=[
                        ProbeEvidenceItem(
                            question_id="q1",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="grp-a",
                        ),
                        ProbeEvidenceItem(
                            question_id="q2",
                            concept_id="queue-operations",
                            is_correct=True,
                            independence_group="grp-b",
                        ),
                        ProbeEvidenceItem(
                            question_id="q3",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="grp-c",
                        ),
                    ],
                )
            ],
        )
    )
    assert res.outcome == "inconclusive"
    assert res.prerequisite_diagnoses[0].conflicting_evidence is True
    assert res.confirmed_gap_concept_ids == []


def test_target_concept_difficulty_when_all_prereqs_mastered():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.50,
            target_evidence_count=5,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.78,
                    evidence_count=8,
                    last_evidence_at=FRESH,
                ),
                PrerequisiteStateInput(
                    concept_id="graph-representations",
                    mastery_prob=0.72,
                    evidence_count=6,
                    last_evidence_at=FRESH,
                ),
            ],
        )
    )
    assert res.outcome == "target_concept_difficulty"
    assert res.confirmed_gap_concept_ids == []


def test_skipped_probe_never_counts_as_failed():
    res = evaluate_diagnostics(
        DiagnosticEvaluateRequest(
            user_id="u1",
            target_concept_id="bfs-traversal",
            target_mastery_prob=0.50,
            now=NOW,
            prerequisites=[
                PrerequisiteStateInput(
                    concept_id="queue-operations",
                    mastery_prob=0.50,
                    evidence_count=2,
                    last_evidence_at=FRESH,
                    probes=[
                        ProbeEvidenceItem(
                            question_id="q1",
                            concept_id="queue-operations",
                            status="skipped",
                            is_correct=None,
                            independence_group="grp-1",
                        ),
                        ProbeEvidenceItem(
                            question_id="q2",
                            concept_id="queue-operations",
                            is_correct=False,
                            independence_group="grp-2",
                        ),
                    ],
                )
            ],
        )
    )
    pd = res.prerequisite_diagnoses[0]
    assert pd.skipped_probes == 1
    assert pd.failed_independent_probes == 1
    assert res.outcome == "inconclusive"


def test_evidence_confidence_scales_with_observation_count():
    low = compute_mastery_confidence(2)
    high = compute_mastery_confidence(20)
    assert low < high
    assert 0.2 < low < 0.3
    assert 0.7 < high < 0.8


def test_fastapi_diagnostics_endpoint_auth(monkeypatch):
    monkeypatch.setenv("AURA_ENGINE_SECRET", "diag-secret")
    body = {"user_id": "u1", "target_concept_id": "bfs-traversal", "target_mastery_prob": 0.5}
    denied = client.post("/internal/v1/diagnostics/evaluate", json=body)
    assert denied.status_code == 401

    ok = client.post(
        "/internal/v1/diagnostics/evaluate",
        headers={"Authorization": "Bearer diag-secret"},
        json=body,
    )
    assert ok.status_code == 200
    assert ok.json()["outcome"] == "target_concept_difficulty"
