from __future__ import annotations

from app.playlist_models import (
    REVISION_INTERVALS,
    MasteryBand,
    PlaylistNextRequest,
    PlaylistNextResponse,
    RevisionIntervalDay,
)


def classify_mastery_band(mastery_prob: float) -> MasteryBand:
    """§9.5 mastery bands."""
    if mastery_prob < 0.40:
        return "below_40"
    if mastery_prob < 0.70:
        return "band_40_69"
    if mastery_prob < 0.85:
        return "band_70_84"
    return "band_85_plus"


def next_revision_interval(current_day: int | None, passed: bool) -> RevisionIntervalDay | None:
    """
    §9.6 Spaced revision schedule: Day 1, 3, 5, 7, 14.
    - Failed review returns None (caller routes back to practice/remediation).
    - Successful review advances to next interval (None after Day 14 completes).
    """
    if not passed:
        return None
    if current_day is None:
        return REVISION_INTERVALS[0]
    for day in REVISION_INTERVALS:
        if day > current_day:
            return day
    return None


def compute_next_playlist_step(req: PlaylistNextRequest) -> PlaylistNextResponse:
    band = classify_mastery_band(req.mastery_prob)

    # 1. If already confirmed at >= 85%, complete playlist and start spaced revision if not yet scheduled
    if band == "band_85_plus" and req.mastery_status == "confirmed":
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="revision",
            next_playlist_status="completed",
            mastery_band=band,
            increment_round=False,
            schedule_revision_day=REVISION_INTERVALS[0],
            notification_kind="revision_due",
            reason="Mastery confirmed (>= 0.85 with retention); playlist completed and Day 1 revision scheduled.",
        )

    # 2. >= 85% unlocks confirmation eligibility ONLY — never auto-confirmed (§7.8 & §9.5)
    if band == "band_85_plus":
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="confirmation",
            next_playlist_status="awaiting_confirmation",
            mastery_band=band,
            increment_round=False,
            notification_kind="confirmation_ready",
            reason="Mastery >= 0.85 makes learner eligible for confirmation assessment (not auto-confirmed).",
        )

    # 3. Escalation safeguard when remediation rounds hit max_rounds
    if req.rounds_used >= req.max_rounds and req.diagnosis_result in (
        "prerequisite_gap",
        "target_concept_difficulty",
    ):
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.current_concept_id,
            next_activity_type=None,
            next_playlist_status="escalated",
            mastery_band=band,
            increment_round=False,
            notification_kind="escalation",
            reason=f"Reached max remediation rounds ({req.max_rounds}); escalated for faculty support.",
        )

    # 4. Diagnosis-guided adaptation (§8 & §10.1)
    if req.diagnosis_result == "prerequisite_gap" and req.confirmed_gap_concept_ids:
        prereq_id = req.confirmed_gap_concept_ids[0]
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=prereq_id,
            next_activity_type="prerequisite_remediation",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=True,
            reason=f"Confirmed prerequisite gap in {prereq_id}; inserting remediation before returning to {req.target_concept_id}.",
        )

    if req.diagnosis_result == "inconclusive":
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="assessment",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=False,
            reason="Diagnosis inconclusive; issuing targeted diagnostic probe before adapting.",
        )

    if req.diagnosis_result == "target_concept_difficulty":
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="intervention",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=True,
            reason="Prerequisites mastered while target remains weak; routing to alternative AITE intervention.",
        )

    # 5. If learner just completed remediation on a prerequisite, return to reassess target
    if (
        req.current_concept_id != req.target_concept_id
        and req.just_completed_type in ("prerequisite_remediation", "intervention", "video")
    ):
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="assessment",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=False,
            reason=f"Completed remediation on {req.current_concept_id}; returning to reassess {req.target_concept_id}.",
        )

    # 6. After an intervention/video on target concept, always reassess (§10.1 step 7)
    if req.just_completed_type in ("video", "intervention"):
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="assessment",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=False,
            reason="Activity completed; reassessment required before updating progression (completion != mastery).",
        )

    # 7. Default mastery-band entry routing (§9.5)
    if band == "below_40":
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="video",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=False,
            reason="Mastery below 40%: start with fundamentals video/text/podcast, then reassess.",
        )

    if band == "band_40_69":
        return PlaylistNextResponse(
            user_id=req.user_id,
            target_concept_id=req.target_concept_id,
            next_concept_id=req.target_concept_id,
            next_activity_type="intervention",
            next_playlist_status="active",
            mastery_band=band,
            increment_round=False,
            reason="Mastery 40-69%: select active AITE intervention (simulator/AI tutor/game), then reassess.",
        )

    # band_70_84
    return PlaylistNextResponse(
        user_id=req.user_id,
        target_concept_id=req.target_concept_id,
        next_concept_id=req.target_concept_id,
        next_activity_type="intervention",
        next_playlist_status="active",
        mastery_band=band,
        increment_round=False,
        reason="Mastery 70-84%: route to applied practice (tracer/code_debug_complete), then reassess.",
    )
