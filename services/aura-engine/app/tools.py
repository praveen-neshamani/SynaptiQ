from __future__ import annotations

from app.aite import _check_arm_safety_and_eligibility
from app.aite_models import ArmDefinition
from app.tools_models import (
    CodeDebugMode,
    ToolCatalogResponse,
    ToolContract,
    ToolEligibilityEntry,
    ToolEligibilityRequest,
    ToolEligibilityResponse,
    ToolCategory,
)

TOOL_CATEGORIES: list[ToolCategory] = [
    "simulator",
    "flashcards",
    "ai_tutor",
    "game",
    "tracer",
    "solved_example",
    "code_debug_complete",
    "podcast",
    "text_learning",
    "feynman",
]

CODE_DEBUG_MODES: list[CodeDebugMode] = ["spot_errors", "fill_missing_code"]

# Mirrors the seeded aura.aite_interventions arm constraints so standalone
# tool eligibility matches AITE Stage 1 hard eligibility.
_TOOL_ARM_DEFAULTS: dict[str, dict[str, object]] = {
    "simulator": {},
    "flashcards": {},
    "ai_tutor": {},
    "game": {},
    "tracer": {"requires_code": True},
    "solved_example": {"is_passive": True, "max_mastery": 0.65},
    "code_debug_complete": {"min_mastery": 0.35, "requires_code": True},
    "podcast": {"is_passive": True, "requires_audio": True},
    "text_learning": {"is_passive": True},
    "feynman": {"min_mastery": 0.55, "requires_mic": True},
}

_COMMON_ERRORS = [
    "401_unauthenticated",
    "403_forbidden_or_ineligible",
    "404_concept_not_found",
    "409_ineligible_veto",
    "422_validation_error",
    "429_rate_limited",
    "503_engine_unavailable",
]

TOOL_CONTRACTS: list[ToolContract] = [
    ToolContract(
        category="simulator",
        purpose="Interactive state/visual model exploration to build intuition for how a concept evolves step by step.",
        supported_concept_types=["visual_stateful", "procedural", "algorithm_trace"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved simulator resource id",
            "actions": "array of learner control actions applied to content_payload.model",
            "runtimeSignals": "optional boolean context flags for eligibility",
        },
        output_contract={
            "state": "current model state after learner actions",
            "predictionPrompt": "optional next-state prediction prompt",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires approved simulator resource whose content_payload.model has a non-empty type",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, simulation_action, tool_completed",
            "payload records learner actions/predictions; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["422_invalid_action_payload"],
    ),
    ToolContract(
        category="flashcards",
        purpose="Atomic recall practice for facts, properties, and complexity rules; not a substitute for first-time deep synthesis.",
        supported_concept_types=["atomic_fact", "property", "complexity_fact"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved flashcards resource id",
            "responses": "array of {cardIndex, remembered, confidence?}",
        },
        output_contract={
            "cards": "sanitized card fronts/backs in study order",
            "summary": "reviewed, remembered, and missed counts",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires approved flashcards resource with non-empty content_payload.cards",
            "veto not_first_time_synthesis for unseen concept below mastery 0.40",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, flashcard_reviewed, tool_completed",
            "payload records per-card recall counts; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["422_invalid_card_response"],
    ),
    ToolContract(
        category="ai_tutor",
        purpose="Socratic, hint-first tutor grounded in approved course content, objectives, and resources with controlled fallback.",
        supported_concept_types=["any_concept_type"],
        modes=["chat", "hint"],
        input_contract={
            "conceptId": "string; concept id",
            "message": "string; learner question or attempt (max 2000 chars)",
            "mode": "chat | hint",
            "history": "up to 10 prior learner/tutor turns",
        },
        output_contract={
            "reply": "grounded tutor response",
            "modelUsed": "string",
            "fallbackLevel": "primary | secondary",
            "usedFallback": "boolean",
            "promptVersion": "versioned prompt id",
        },
        eligibility_rules=[
            "requires OpenRouter quota/latency availability and guardrails",
            "eligible fallback arm when the eligible set is empty (never bypasses safety)",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, tutor_message, tool_completed",
            "payload records mode, model, fallback level, and message length only (no PII)",
        ],
        error_states=_COMMON_ERRORS + ["422_invalid_message_or_history", "503_ai_unavailable"],
    ),
    ToolContract(
        category="game",
        purpose="Quest-style active reinforcement challenge for engagement and applied practice.",
        supported_concept_types=["procedural", "rule_based", "quest_suitable"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved game resource id",
            "answers": "array of quest step answers",
        },
        output_contract={
            "quest": "sanitized quest title and steps",
            "score": "completed/correct step summary",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires approved game resource with content_payload.quest.steps or content_payload.quests",
            "veto under high_frustration",
            "veto under strict_exam_mode",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, answer_submitted, tool_completed",
            "payload records quest step correctness; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["409_veto_high_frustration", "409_veto_strict_exam_mode"],
    ),
    ToolContract(
        category="tracer",
        purpose="Line-by-line program execution tracing with inspectable state for algorithm and code concepts.",
        supported_concept_types=["code_or_algorithm", "stepwise_execution"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved tracer resource id",
            "language": "supported language code",
            "stdin": "optional program input",
        },
        output_contract={
            "trace": "ordered execution steps with variable/line state (output treated as untrusted)",
            "executionStatus": "succeeded | failed | unavailable",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires code/algorithm concept artifact (requires_code)",
            "requires approved tracer resource with content_payload.source_code or artifact",
            "requires safe execution support (Judge0 configured)",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, trace_step_viewed, tool_completed",
            "payload records inspected steps and execution status; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["503_execution_unavailable"],
    ),
    ToolContract(
        category="solved_example",
        purpose="Annotated worked traces demonstrating step-by-step problem solving; prioritized when mastery is below 0.65.",
        supported_concept_types=["worked_problem", "procedural"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved solved_example resource id",
            "revealedStep": "optional integer step index viewed",
        },
        output_contract={
            "steps": "worked trace steps with explanations",
            "selfExplanationPrompt": "prompt asking learner to explain the next step",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires approved solved_example resource with non-empty content_payload.steps",
            "allowed/prioritized when mastery is below 0.65 (arm ceiling 0.65)",
            "counts as passive arm: max 2 consecutive passive arms",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, tool_progress, tool_completed",
            "payload records revealed steps and self-explanation; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["422_invalid_step_index"],
    ),
    ToolContract(
        category="code_debug_complete",
        purpose="Debugging and completion practice with two modes: Spot Errors and Fill Missing Code.",
        supported_concept_types=["code_or_algorithm"],
        modes=["spot_errors", "fill_missing_code"],
        input_contract={
            "conceptId": "string; concept id",
            "mode": "spot_errors | fill_missing_code",
            "resourceId": "string; approved code_debug_complete resource matching mode",
            "submission": "error locations/description or completed code snippet",
        },
        output_contract={
            "mode": "spot_errors | fill_missing_code",
            "evaluation": "server-verified comparison summary (no hidden solutions leaked)",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires code artifact (requires_code) and approved code_debug_complete resource",
            "requires mastery >= 0.35",
            "veto unseen novices (has_seen_concept required)",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, debug_fix_submitted, tool_completed",
            "payload records mode, attempts, correctness counts; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["422_invalid_debug_mode_or_resource"],
    ),
    ToolContract(
        category="podcast",
        purpose="Prepared audio explanation for conceptual walkthroughs and low-screen study.",
        supported_concept_types=["conceptual", "narrative"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved podcast resource id",
            "segmentIndex": "optional segment index listened to",
        },
        output_contract={
            "audioUrl": "prepared audio reference (never raw audio bytes)",
            "segments": "optional chapter/segment metadata",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires approved podcast resource with prepared audio reference",
            "requires learner audio capability",
            "requires adequate bandwidth",
            "veto during active coding",
            "counts as passive arm: max 2 consecutive passive arms",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, podcast_segment_completed, tool_completed",
            "payload records listened segments/duration; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["409_veto_active_coding", "409_insufficient_bandwidth"],
    ),
    ToolContract(
        category="text_learning",
        purpose="Structured reading passage paired with 4-5 comprehension check questions.",
        supported_concept_types=["reading_content_with_check_questions"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "resourceId": "string; approved text_learning resource id",
            "answers": "array of comprehension question answers",
        },
        output_contract={
            "reading": "reading passage content",
            "questions": "4-5 comprehension check questions",
            "checkSummary": "graded comprehension results",
            "evidenceEvent": "event payload for POST /api/v1/tools/activity",
        },
        eligibility_rules=[
            "requires approved text resource with reading content",
            "requires 4-5 check questions in content_payload.questions",
            "veto under reading fatigue",
            "veto under repeated bounce",
            "counts as passive arm: max 2 consecutive passive arms",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, reading_check_submitted, tool_completed",
            "payload records comprehension counts; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["409_veto_reading_fatigue", "409_veto_repeated_bounce"],
    ),
    ToolContract(
        category="feynman",
        purpose="Learner explains a previously seen concept in plain words; rubric-grounded NLP feedback checks clarity and accuracy.",
        supported_concept_types=["explainable_concept", "previously_seen"],
        modes=["default"],
        input_contract={
            "conceptId": "string; concept id",
            "explanation": "learner plain-language explanation or speech transcript (max 4000 chars)",
            "runtimeSignals": "microphone capability and low-confidence signal",
        },
        output_contract={
            "verdict": "strong | developing | needs_review",
            "clarity_score": "float 0..1",
            "accuracy_score": "float 0..1",
            "missing_concepts": "list of missing ideas",
            "misconceptions": "list of misconceptions",
            "follow_up_question": "string",
            "feedback": "string",
            "modelUsed": "primary or secondary model id",
            "fallbackLevel": "primary | secondary",
            "promptVersion": "versioned prompt id",
        },
        eligibility_rules=[
            "requires microphone capability and NLP readiness (LLM configured)",
            "requires previously seen concept (has_seen_concept)",
            "requires mastery >= 0.55",
            "veto unseen concept",
            "veto acute low_confidence_dip",
            "same-arm cooldown: 2 turns except mandatory retry",
        ],
        assessment_evidence_capture=[
            "learning_activity_logs events: tool_started, reflection_submitted, tool_completed",
            "payload records verdict, scores, model/fallback metadata; never updates mastery directly",
        ],
        error_states=_COMMON_ERRORS + ["409_veto_low_confidence_dip", "503_ai_evaluation_unavailable"],
    ),
]


def get_tool_catalog() -> ToolCatalogResponse:
    return ToolCatalogResponse(
        categories=list(TOOL_CATEGORIES),
        code_debug_modes=list(CODE_DEBUG_MODES),
        tools=TOOL_CONTRACTS,
    )


def _arm_for_tool(category: ToolCategory) -> ArmDefinition:
    defaults = _TOOL_ARM_DEFAULTS.get(category, {})
    return ArmDefinition(arm_id=category, **defaults)


def evaluate_tool_eligibility(req: ToolEligibilityRequest) -> ToolEligibilityResponse:
    config = req.config
    requested = list(dict.fromkeys(req.tools)) if req.tools else list(TOOL_CATEGORIES)

    entries: list[ToolEligibilityEntry] = []
    hard_eligible: list[ToolCategory] = []
    selectable: list[ToolCategory] = []

    for category in requested:
        arm = _arm_for_tool(category)
        hard_veto = _check_arm_safety_and_eligibility(
            arm, req.context, config, bypass_cooldown_only=True
        )
        full_veto = _check_arm_safety_and_eligibility(arm, req.context, config)
        entries.append(
            ToolEligibilityEntry(
                category=category,
                is_eligible=hard_veto is None,
                eligible_for_selection=full_veto is None,
                veto_reason=hard_veto,
                selection_veto_reason=full_veto,
            )
        )
        if hard_veto is None:
            hard_eligible.append(category)
        if full_veto is None:
            selectable.append(category)

    # Safe fallback list: hard-eligible AI Tutor/Text arms (never bypasses safety).
    fallback_tools = [
        fb for fb in config.fallback_arms if fb in hard_eligible and fb in requested
    ]

    return ToolEligibilityResponse(
        concept_id=req.concept_id,
        entries=entries,
        eligible_tools=hard_eligible,
        selectable_tools=selectable,
        fallback_tools=fallback_tools,
        fallback_used=len(selectable) == 0 and len(fallback_tools) > 0,
    )
