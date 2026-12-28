from fastapi.testclient import TestClient

from app.main import app
from app.playlist import classify_mastery_band, compute_next_playlist_step, next_revision_interval
from app.playlist_models import PlaylistNextRequest

client = TestClient(app)


def test_mastery_bands_match_spec():
    assert classify_mastery_band(0.39) == "below_40"
    assert classify_mastery_band(0.40) == "band_40_69"
    assert classify_mastery_band(0.69) == "band_40_69"
    assert classify_mastery_band(0.70) == "band_70_84"
    assert classify_mastery_band(0.84) == "band_70_84"
    assert classify_mastery_band(0.85) == "band_85_plus"


def test_below_40_routes_to_video_then_reassess():
    entry = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.25,
        )
    )
    assert entry.next_activity_type == "video"
    assert entry.next_playlist_status == "active"

    after_video = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.25,
            just_completed_type="video",
        )
    )
    assert after_video.next_activity_type == "assessment"


def test_confirmed_prerequisite_gap_inserts_remediation_only_when_confirmed():
    gap = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.45,
            diagnosis_result="prerequisite_gap",
            confirmed_gap_concept_ids=["queue-operations"],
        )
    )
    assert gap.next_activity_type == "prerequisite_remediation"
    assert gap.next_concept_id == "queue-operations"
    assert gap.increment_round is True

    # Inconclusive diagnosis MUST NOT insert prerequisite remediation
    inc = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.45,
            diagnosis_result="inconclusive",
            confirmed_gap_concept_ids=[],
        )
    )
    assert inc.next_activity_type == "assessment"
    assert inc.next_concept_id == "bfs-traversal"
    assert inc.increment_round is False


def test_target_difficulty_routes_to_alternative_intervention():
    res = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.52,
            diagnosis_result="target_concept_difficulty",
        )
    )
    assert res.next_activity_type == "intervention"
    assert res.next_concept_id == "bfs-traversal"
    assert res.increment_round is True


def test_85_percent_triggers_confirmation_not_auto_completion():
    elig = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.88,
            mastery_status="eligible_for_confirmation",
        )
    )
    assert elig.next_activity_type == "confirmation"
    assert elig.next_playlist_status == "awaiting_confirmation"
    assert elig.notification_kind == "confirmation_ready"

    conf = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.90,
            mastery_status="confirmed",
        )
    )
    assert conf.next_playlist_status == "completed"
    assert conf.schedule_revision_day == 1


def test_escalation_at_max_rounds():
    esc = compute_next_playlist_step(
        PlaylistNextRequest(
            user_id="u1",
            course_id="dsa-101",
            target_concept_id="bfs-traversal",
            current_concept_id="bfs-traversal",
            mastery_prob=0.40,
            rounds_used=3,
            max_rounds=3,
            diagnosis_result="target_concept_difficulty",
        )
    )
    assert esc.next_playlist_status == "escalated"
    assert esc.next_activity_type is None
    assert esc.notification_kind == "escalation"


def test_spaced_revision_intervals_1_3_5_7_14():
    assert next_revision_interval(None, True) == 1
    assert next_revision_interval(1, True) == 3
    assert next_revision_interval(3, True) == 5
    assert next_revision_interval(5, True) == 7
    assert next_revision_interval(7, True) == 14
    assert next_revision_interval(14, True) is None
    assert next_revision_interval(3, False) is None


def test_fastapi_playlist_endpoint_requires_auth(monkeypatch):
    monkeypatch.setenv("AURA_ENGINE_SECRET", "playlist-secret")
    body = {
        "user_id": "u1",
        "course_id": "dsa-101",
        "target_concept_id": "bfs-traversal",
        "current_concept_id": "bfs-traversal",
        "mastery_prob": 0.55,
    }
    assert client.post("/internal/v1/playlist/next", json=body).status_code == 401
    ok = client.post(
        "/internal/v1/playlist/next",
        headers={"Authorization": "Bearer playlist-secret"},
        json=body,
    )
    assert ok.status_code == 200
    assert ok.json()["mastery_band"] == "band_40_69"
