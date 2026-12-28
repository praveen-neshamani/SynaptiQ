from __future__ import annotations

from datetime import datetime, timezone

from app.diagnostics_models import (
    DiagnosticConfig,
    DiagnosticEvaluateRequest,
    DiagnosticEvaluateResponse,
    DiagnosticOutcome,
    PrerequisiteDiagnosisResult,
    PrerequisiteStateInput,
    ProbeEvidenceItem,
)

# Prior pseudo-count K for smooth evidence-count confidence: n / (n + K).
# Examples: n=0 -> 0.00, n=2 -> 0.25, n=6 -> 0.50, n=20 -> 0.77.
CONFIDENCE_HALF_SATURATION_N = 6.0


def compute_mastery_confidence(evidence_count: int) -> float:
    if evidence_count <= 0:
        return 0.0
    return round(evidence_count / (evidence_count + CONFIDENCE_HALF_SATURATION_N), 4)


def _is_stale(
    last_evidence_at: datetime | None,
    now: datetime,
    stale_days: float,
) -> bool:
    if last_evidence_at is None:
        return True
    ts = last_evidence_at if last_evidence_at.tzinfo else last_evidence_at.replace(tzinfo=timezone.utc)
    elapsed_days = max(0.0, (now - ts).total_seconds() / 86400.0)
    return elapsed_days > stale_days


def _deduplicate_independent_probes(
    probes: list[ProbeEvidenceItem],
    require_independent: bool,
) -> tuple[list[ProbeEvidenceItem], int]:
    """
    Safeguard 1: Independent evidence.
    - Skipped probes are counted separately and never treated as failed.
    - When require_independent=True, responses sharing the same question_id or
      independence_group collapse into a single independent unit of evidence.
      If conflicting outcomes exist within the same group, mark the group ambiguous
      by keeping it out of passed/failed certainty.
    """
    skipped_count = 0
    answered: list[ProbeEvidenceItem] = []
    for p in probes:
        if p.status == "skipped" or p.is_correct is None:
            skipped_count += 1
        else:
            answered.append(p)

    if not require_independent:
        return answered, skipped_count

    groups: dict[str, list[ProbeEvidenceItem]] = {}
    for p in answered:
        key = (p.independence_group or p.question_id).strip()
        groups.setdefault(key, []).append(p)

    independent: list[ProbeEvidenceItem] = []
    for group_items in groups.values():
        outcomes = {bool(item.is_correct) for item in group_items}
        if len(outcomes) == 1:
            # All responses in this near-identical group agree -> counts as ONE piece of evidence.
            independent.append(group_items[0])
        else:
            # Conflicting answers within the same group -> retain newest with is_correct preserved
            # alongside one disagreeing item so outer conflict check detects ambiguity safely.
            independent.extend([group_items[0], group_items[1]])
    return independent, skipped_count


def _diagnose_single_prerequisite(
    prereq: PrerequisiteStateInput,
    now: datetime,
    config: DiagnosticConfig,
) -> PrerequisiteDiagnosisResult:
    """Safeguard 3: Diagnose each prerequisite independently."""
    mastery = prereq.mastery_prob
    confidence = compute_mastery_confidence(prereq.evidence_count)
    stale = _is_stale(prereq.last_evidence_at, now, config.stale_mastery_days)

    indep_probes, skipped_count = _deduplicate_independent_probes(
        prereq.probes,
        require_independent=config.require_independent_probes,
    )

    passed = sum(1 for p in indep_probes if p.is_correct is True)
    failed = sum(1 for p in indep_probes if p.is_correct is False)
    indep_count = len(indep_probes)

    # Check within-probe conflict AND probe-vs-mastery conflict
    probe_conflict = passed > 0 and failed > 0
    mastery_conflict = (
        mastery is not None
        and not stale
        and mastery >= config.prerequisite_mastery_threshold
        and failed >= config.min_failed_prerequisite_probes
    )
    conflicting = probe_conflict or mastery_conflict

    # Rule A: Reject conflicting evidence rather than forcing a gap
    if config.reject_conflicting_evidence and conflicting:
        return PrerequisiteDiagnosisResult(
            concept_id=prereq.concept_id,
            title=prereq.title,
            status="inconclusive",
            mastery_prob=mastery,
            evidence_count=prereq.evidence_count,
            mastery_confidence=confidence,
            is_stale=stale,
            raw_probe_count=len(prereq.probes),
            independent_probe_count=indep_count,
            passed_independent_probes=passed,
            failed_independent_probes=failed,
            skipped_probes=skipped_count,
            conflicting_evidence=True,
            needs_fresh_probe=True,
            reason="Conflicting prerequisite evidence detected; gather another probe.",
        )

    # Rule B: Confirmed prerequisite gap requires enough independent failed probes
    # (allow_mastery_only_gap_confirmation=False blocks mastery-only confirmation).
    if (
        indep_count >= config.min_prerequisite_probe_responses
        and failed >= config.min_failed_prerequisite_probes
    ):
        return PrerequisiteDiagnosisResult(
            concept_id=prereq.concept_id,
            title=prereq.title,
            status="confirmed_gap",
            mastery_prob=mastery,
            evidence_count=prereq.evidence_count,
            mastery_confidence=confidence,
            is_stale=stale,
            raw_probe_count=len(prereq.probes),
            independent_probe_count=indep_count,
            passed_independent_probes=passed,
            failed_independent_probes=failed,
            skipped_probes=skipped_count,
            conflicting_evidence=False,
            needs_fresh_probe=False,
            reason=(
                f"Confirmed prerequisite gap from {failed} independent failed probes "
                f"(mastery confidence {confidence:.2f})."
            ),
        )

    # Rule C: Stale mastery triggers fresh probing instead of confirming or clearing
    if mastery is not None and stale:
        return PrerequisiteDiagnosisResult(
            concept_id=prereq.concept_id,
            title=prereq.title,
            status="needs_probe",
            mastery_prob=mastery,
            evidence_count=prereq.evidence_count,
            mastery_confidence=confidence,
            is_stale=True,
            raw_probe_count=len(prereq.probes),
            independent_probe_count=indep_count,
            passed_independent_probes=passed,
            failed_independent_probes=failed,
            skipped_probes=skipped_count,
            conflicting_evidence=False,
            needs_fresh_probe=True,
            reason="Prerequisite mastery estimate is stale; fresh probe required.",
        )

    # Rule D: Fresh mastery >= threshold with no failed probes -> mastered
    if (
        mastery is not None
        and not stale
        and mastery >= config.prerequisite_mastery_threshold
        and failed == 0
    ):
        return PrerequisiteDiagnosisResult(
            concept_id=prereq.concept_id,
            title=prereq.title,
            status="mastered",
            mastery_prob=mastery,
            evidence_count=prereq.evidence_count,
            mastery_confidence=confidence,
            is_stale=False,
            raw_probe_count=len(prereq.probes),
            independent_probe_count=indep_count,
            passed_independent_probes=passed,
            failed_independent_probes=failed,
            skipped_probes=skipped_count,
            conflicting_evidence=False,
            needs_fresh_probe=False,
            reason="Fresh prerequisite mastery meets threshold with no failed probes.",
        )

    # Rule E: Mastery-only confirmation explicitly disabled when probes are insufficient
    if (
        config.allow_mastery_only_gap_confirmation
        and mastery is not None
        and mastery < config.prerequisite_mastery_threshold
    ):
        return PrerequisiteDiagnosisResult(
            concept_id=prereq.concept_id,
            title=prereq.title,
            status="confirmed_gap",
            mastery_prob=mastery,
            evidence_count=prereq.evidence_count,
            mastery_confidence=confidence,
            is_stale=stale,
            raw_probe_count=len(prereq.probes),
            independent_probe_count=indep_count,
            passed_independent_probes=passed,
            failed_independent_probes=failed,
            skipped_probes=skipped_count,
            conflicting_evidence=False,
            needs_fresh_probe=False,
            reason="Confirmed gap via low mastery (mastery-only confirmation enabled).",
        )

    # Rule F: All independent probes passed without mastery below threshold -> mastered if enough probes
    if (
        indep_count >= config.min_prerequisite_probe_responses
        and failed == 0
        and passed == indep_count
        and (mastery is None or mastery >= config.prerequisite_mastery_threshold)
    ):
        return PrerequisiteDiagnosisResult(
            concept_id=prereq.concept_id,
            title=prereq.title,
            status="mastered",
            mastery_prob=mastery,
            evidence_count=prereq.evidence_count,
            mastery_confidence=confidence,
            is_stale=stale,
            raw_probe_count=len(prereq.probes),
            independent_probe_count=indep_count,
            passed_independent_probes=passed,
            failed_independent_probes=failed,
            skipped_probes=skipped_count,
            conflicting_evidence=False,
            needs_fresh_probe=False,
            reason=f"Passed {passed} independent prerequisite probes.",
        )

    return PrerequisiteDiagnosisResult(
        concept_id=prereq.concept_id,
        title=prereq.title,
        status="inconclusive",
        mastery_prob=mastery,
        evidence_count=prereq.evidence_count,
        mastery_confidence=confidence,
        is_stale=stale,
        raw_probe_count=len(prereq.probes),
        independent_probe_count=indep_count,
        passed_independent_probes=passed,
        failed_independent_probes=failed,
        skipped_probes=skipped_count,
        conflicting_evidence=False,
        needs_fresh_probe=True,
        reason=(
            f"Insufficient independent prerequisite evidence "
            f"({indep_count}/{config.min_prerequisite_probe_responses} probes, "
            f"{failed}/{config.min_failed_prerequisite_probes} failed); probe before deciding."
        ),
    )


def evaluate_diagnostics(req: DiagnosticEvaluateRequest) -> DiagnosticEvaluateResponse:
    now = req.now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    cfg = req.config
    target_confidence = compute_mastery_confidence(req.target_evidence_count)

    target_indep, _ = _deduplicate_independent_probes(
        req.target_probes,
        require_independent=cfg.require_independent_probes,
    )
    target_failed = sum(1 for p in target_indep if p.is_correct is False)
    target_is_weak = (
        (req.target_mastery_prob is not None and req.target_mastery_prob < cfg.target_mastery_threshold)
        or target_failed > 0
    )

    prereq_results = [
        _diagnose_single_prerequisite(p, now=now, config=cfg)
        for p in req.prerequisites
    ]

    confirmed_gaps = [r.concept_id for r in prereq_results if r.status == "confirmed_gap"]
    recommended_probes = [
        r.concept_id for r in prereq_results if r.needs_fresh_probe
    ]

    outcome: DiagnosticOutcome
    if confirmed_gaps:
        outcome = "prerequisite_gap"
        reason = (
            f"Confirmed gap in prerequisite(s): {', '.join(confirmed_gaps)}. "
            "Other prerequisites were evaluated independently."
        )
    elif (
        target_is_weak
        and (
            len(prereq_results) == 0
            or all(r.status == "mastered" for r in prereq_results)
        )
    ):
        outcome = "target_concept_difficulty"
        reason = (
            "All candidate prerequisites are mastered, while target concept remains below "
            f"{cfg.target_mastery_threshold:.2f} or shows failed target probes."
        )
    else:
        outcome = "inconclusive"
        if not target_is_weak:
            reason = "No sufficient evidence of target-concept difficulty yet."
        else:
            reason = (
                "Prerequisite evidence is incomplete, stale, or conflicting; "
                "gather additional independent probe responses rather than forcing a diagnosis."
            )

    return DiagnosticEvaluateResponse(
        user_id=req.user_id,
        target_concept_id=req.target_concept_id,
        outcome=outcome,
        target_mastery_prob=req.target_mastery_prob,
        target_mastery_confidence=target_confidence,
        target_is_weak=target_is_weak,
        confirmed_gap_concept_ids=confirmed_gaps,
        recommended_probe_concept_ids=recommended_probes,
        prerequisite_diagnoses=prereq_results,
        reason=reason,
    )
