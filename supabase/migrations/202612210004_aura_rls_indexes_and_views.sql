-- =====================================================================
-- AURA Migration 0004: Privileges, RLS Policies, Append-Only Locks,
-- Indexes & Course-Scoped Faculty Analytics Views
-- Depends on: 0001, 0002, 0003
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Lock Down Schema & Default Privileges
-- ---------------------------------------------------------------------
REVOKE ALL ON SCHEMA aura FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA aura TO authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA aura FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA aura FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA aura TO service_role;

-- Service role: full CRUD on mutable tables
GRANT SELECT, INSERT, UPDATE, DELETE ON
  aura.users,
  aura.roles,
  aura.role_assignments,
  aura.identity_mappings,
  aura.courses,
  aura.course_memberships,
  aura.faculty_assignments,
  aura.chapters,
  aura.concepts,
  aura.concept_prerequisites,
  aura.learning_objectives,
  aura.learning_resources,
  aura.assessments,
  aura.question_bank,
  aura.question_concept_map,
  aura.assessment_questions,
  aura.programming_test_cases,
  aura.assessment_attempts,
  aura.question_responses,
  aura.code_submissions,
  aura.hint_usage_logs,
  aura.learning_activity_logs,
  aura.mastery_model_versions,
  aura.learner_concept_mastery,
  aura.learning_sessions,
  aura.playlist_instances,
  aura.playlist_activities,
  aura.playlist_transitions,
  aura.aite_model_versions,
  aura.aite_interventions,
  aura.aite_linucb_state,
  aura.revision_schedules,
  aura.revision_attempts,
  aura.notifications,
  aura.announcements,
  aura.graph_outbox
TO service_role;

-- Append-only research & audit tables: SELECT + INSERT ONLY (no UPDATE/DELETE/TRUNCATE)
GRANT SELECT, INSERT ON
  aura.role_audit_log,
  aura.mastery_evidence,
  aura.mastery_history,
  aura.aite_decisions,
  aura.aite_outcomes,
  aura.aite_eligibility_logs,
  aura.system_audit_logs
TO service_role;

-- Authenticated (browser/user-scoped JWT) gets read-only SELECT on safe columns/tables only.
-- ZERO direct browser writes on aura.* (all mutations run via verified Next.js BFF -> service_role).
GRANT SELECT (
  id, email, email_verified, display_name, avatar_url,
  is_active, preferences, created_at, updated_at, last_login_at
) ON aura.users TO authenticated; -- password_hash excluded

GRANT SELECT (
  id, category, item_format, difficulty, difficulty_type, phase_pool,
  prompt, options, rubric, hints, expected_time_sec, explanation,
  ai_generated, reviewed_by, review_status, embedding, created_at, updated_at
) ON aura.question_bank TO authenticated; -- correct_answer excluded

GRANT SELECT ON
  aura.roles,
  aura.role_assignments,
  aura.courses,
  aura.course_memberships,
  aura.faculty_assignments,
  aura.chapters,
  aura.concepts,
  aura.concept_prerequisites,
  aura.learning_objectives,
  aura.learning_resources,
  aura.assessments,
  aura.question_concept_map,
  aura.assessment_questions,
  aura.programming_test_cases,
  aura.assessment_attempts,
  aura.question_responses,
  aura.code_submissions,
  aura.hint_usage_logs,
  aura.learning_activity_logs,
  aura.mastery_model_versions,
  aura.learner_concept_mastery,
  aura.mastery_evidence,
  aura.mastery_history,
  aura.learning_sessions,
  aura.playlist_instances,
  aura.playlist_activities,
  aura.playlist_transitions,
  aura.aite_model_versions,
  aura.aite_interventions,
  aura.aite_decisions,
  aura.aite_outcomes,
  aura.aite_eligibility_logs,
  aura.revision_schedules,
  aura.revision_attempts,
  aura.notifications,
  aura.announcements
TO authenticated;
-- Intentionally excluded from authenticated:
--   aura.identity_mappings, aura.role_audit_log, aura.aite_linucb_state,
--   aura.graph_outbox, aura.system_audit_logs

-- ---------------------------------------------------------------------
-- 2. Enable RLS on Every aura.* Table
-- ---------------------------------------------------------------------
ALTER TABLE aura.users                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.roles                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.role_assignments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.identity_mappings       ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.role_audit_log          ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.courses                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.course_memberships      ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.faculty_assignments     ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.chapters                ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.concepts                ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.concept_prerequisites   ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.learning_objectives     ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.learning_resources      ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.assessments             ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.question_bank           ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.question_concept_map    ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.assessment_questions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.programming_test_cases  ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.assessment_attempts     ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.question_responses      ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.code_submissions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.hint_usage_logs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.learning_activity_logs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.mastery_model_versions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.learner_concept_mastery ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.mastery_evidence        ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.mastery_history         ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.learning_sessions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.playlist_instances      ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.playlist_activities     ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.playlist_transitions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.aite_model_versions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.aite_interventions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.aite_decisions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.aite_outcomes           ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.aite_eligibility_logs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.aite_linucb_state       ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.revision_schedules      ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.revision_attempts       ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.notifications           ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.announcements           ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.graph_outbox            ENABLE ROW LEVEL SECURITY;
ALTER TABLE aura.system_audit_logs       ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- 3. RLS SELECT Policies (scoped via aura.current_user_id())
-- ---------------------------------------------------------------------

-- Identity & courses
CREATE POLICY users_select_scoped ON aura.users FOR SELECT TO authenticated
  USING (
    id = aura.current_user_id()
    OR aura.has_role('admin')
    OR EXISTS (
      SELECT 1 FROM aura.course_memberships cm
      WHERE cm.user_id = aura.users.id
        AND aura.is_faculty_for_course(cm.course_id)
    )
  );

CREATE POLICY roles_select_auth ON aura.roles FOR SELECT TO authenticated
  USING (true);

CREATE POLICY role_assignments_select_scoped ON aura.role_assignments FOR SELECT TO authenticated
  USING (user_id = aura.current_user_id() OR aura.has_role('admin'));

CREATE POLICY courses_select_scoped ON aura.courses FOR SELECT TO authenticated
  USING (
    is_published = true
    OR aura.is_faculty_for_course(id)
    OR EXISTS (
      SELECT 1 FROM aura.course_memberships cm
      WHERE cm.course_id = aura.courses.id
        AND cm.user_id = aura.current_user_id()
    )
  );

CREATE POLICY memberships_select_scoped ON aura.course_memberships FOR SELECT TO authenticated
  USING (user_id = aura.current_user_id() OR aura.is_faculty_for_course(course_id));

CREATE POLICY faculty_assignments_select_scoped ON aura.faculty_assignments FOR SELECT TO authenticated
  USING (faculty_id = aura.current_user_id() OR aura.has_role('admin'));

-- Curriculum (readable by enrolled learners & assigned faculty/admin)
CREATE POLICY chapters_select_scoped ON aura.chapters FOR SELECT TO authenticated
  USING (
    aura.is_faculty_for_course(course_id)
    OR EXISTS (
      SELECT 1 FROM aura.courses c
      WHERE c.id = aura.chapters.course_id AND c.is_published = true
    )
    OR EXISTS (
      SELECT 1 FROM aura.course_memberships cm
      WHERE cm.course_id = aura.chapters.course_id
        AND cm.user_id = aura.current_user_id()
    )
  );

CREATE POLICY concepts_select_scoped ON aura.concepts FOR SELECT TO authenticated
  USING (
    aura.is_faculty_for_course(course_id)
    OR EXISTS (
      SELECT 1 FROM aura.courses c
      WHERE c.id = aura.concepts.course_id AND c.is_published = true
    )
    OR EXISTS (
      SELECT 1 FROM aura.course_memberships cm
      WHERE cm.course_id = aura.concepts.course_id
        AND cm.user_id = aura.current_user_id()
    )
  );

CREATE POLICY prerequisites_select_auth ON aura.concept_prerequisites FOR SELECT TO authenticated
  USING (true);

CREATE POLICY objectives_select_auth ON aura.learning_objectives FOR SELECT TO authenticated
  USING (true);

CREATE POLICY resources_select_scoped ON aura.learning_resources FOR SELECT TO authenticated
  USING (
    review_status = 'approved'
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.learning_resources.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

-- Assessments & Questions
CREATE POLICY assessments_select_scoped ON aura.assessments FOR SELECT TO authenticated
  USING (
    review_status = 'approved'
    OR aura.is_faculty_for_course(course_id)
  );

CREATE POLICY question_bank_select_scoped ON aura.question_bank FOR SELECT TO authenticated
  USING (
    review_status = 'approved'
    OR aura.has_role('admin')
    OR EXISTS (
      SELECT 1 FROM aura.question_concept_map qcm
      JOIN aura.concepts c ON c.id = qcm.concept_id
      WHERE qcm.question_id = aura.question_bank.id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY qcm_select_auth ON aura.question_concept_map FOR SELECT TO authenticated
  USING (true);

CREATE POLICY aq_select_auth ON aura.assessment_questions FOR SELECT TO authenticated
  USING (true);

-- Private test cases NEVER readable by students
CREATE POLICY test_cases_select_scoped ON aura.programming_test_cases FOR SELECT TO authenticated
  USING (
    is_private = false
    OR aura.has_role('admin')
    OR EXISTS (
      SELECT 1 FROM aura.question_concept_map qcm
      JOIN aura.concepts c ON c.id = qcm.concept_id
      WHERE qcm.question_id = aura.programming_test_cases.question_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

-- Evidence (own rows or faculty for that course / admin)
CREATE POLICY attempts_select_scoped ON aura.assessment_attempts FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.assessments a
      WHERE a.id = aura.assessment_attempts.assessment_id
        AND aura.is_faculty_for_course(a.course_id)
    )
  );

CREATE POLICY responses_select_scoped ON aura.question_responses FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.question_responses.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
    OR aura.has_role('admin')
  );

CREATE POLICY code_submissions_select_scoped ON aura.code_submissions FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR aura.has_role('admin')
    OR EXISTS (
      SELECT 1 FROM aura.question_concept_map qcm
      JOIN aura.concepts c ON c.id = qcm.concept_id
      WHERE qcm.question_id = aura.code_submissions.question_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY hint_logs_select_scoped ON aura.hint_usage_logs FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.hint_usage_logs.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
    OR aura.has_role('admin')
  );

CREATE POLICY activity_logs_select_scoped ON aura.learning_activity_logs FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR (course_id IS NOT NULL AND aura.is_faculty_for_course(course_id))
    OR aura.has_role('admin')
  );

-- Mastery
CREATE POLICY mastery_models_select_auth ON aura.mastery_model_versions FOR SELECT TO authenticated
  USING (true);

CREATE POLICY learner_mastery_select_scoped ON aura.learner_concept_mastery FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.learner_concept_mastery.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY mastery_evidence_select_scoped ON aura.mastery_evidence FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.mastery_evidence.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY mastery_history_select_scoped ON aura.mastery_history FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.mastery_history.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

-- Playlist
CREATE POLICY sessions_select_scoped ON aura.learning_sessions FOR SELECT TO authenticated
  USING (user_id = aura.current_user_id() OR aura.is_faculty_for_course(course_id));

CREATE POLICY playlists_select_scoped ON aura.playlist_instances FOR SELECT TO authenticated
  USING (user_id = aura.current_user_id() OR aura.is_faculty_for_course(course_id));

CREATE POLICY playlist_activities_select_scoped ON aura.playlist_activities FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM aura.playlist_instances pi
      WHERE pi.id = aura.playlist_activities.playlist_id
        AND (pi.user_id = aura.current_user_id() OR aura.is_faculty_for_course(pi.course_id))
    )
  );

CREATE POLICY playlist_transitions_select_scoped ON aura.playlist_transitions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM aura.playlist_instances pi
      WHERE pi.id = aura.playlist_transitions.playlist_id
        AND (pi.user_id = aura.current_user_id() OR aura.is_faculty_for_course(pi.course_id))
    )
  );

-- AITE
CREATE POLICY aite_models_select_auth ON aura.aite_model_versions FOR SELECT TO authenticated
  USING (true);

CREATE POLICY aite_interventions_select_auth ON aura.aite_interventions FOR SELECT TO authenticated
  USING (true);

CREATE POLICY aite_decisions_select_scoped ON aura.aite_decisions FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.aite_decisions.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY aite_outcomes_select_scoped ON aura.aite_outcomes FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.aite_outcomes.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY aite_eligibility_select_faculty ON aura.aite_eligibility_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.aite_eligibility_logs.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

-- Revision, Notifications & Announcements
CREATE POLICY revisions_select_scoped ON aura.revision_schedules FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.concepts c
      WHERE c.id = aura.revision_schedules.concept_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY revision_attempts_select_scoped ON aura.revision_attempts FOR SELECT TO authenticated
  USING (
    user_id = aura.current_user_id()
    OR EXISTS (
      SELECT 1 FROM aura.revision_schedules rs
      JOIN aura.concepts c ON c.id = rs.concept_id
      WHERE rs.id = aura.revision_attempts.schedule_id
        AND aura.is_faculty_for_course(c.course_id)
    )
  );

CREATE POLICY notifications_select_own ON aura.notifications FOR SELECT TO authenticated
  USING (user_id = aura.current_user_id() OR aura.has_role('admin'));

CREATE POLICY announcements_select_scoped ON aura.announcements FOR SELECT TO authenticated
  USING (
    aura.is_faculty_for_course(course_id)
    OR EXISTS (
      SELECT 1 FROM aura.course_memberships cm
      WHERE cm.course_id = aura.announcements.course_id
        AND cm.user_id = aura.current_user_id()
    )
  );

-- ---------------------------------------------------------------------
-- 4. Indexes (FKs, Hot Query Paths & Partial Worker Indexes)
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_aura_identity_user
  ON aura.identity_mappings (user_id);

CREATE INDEX IF NOT EXISTS idx_aura_role_assignments_role
  ON aura.role_assignments (role_code, user_id);

CREATE INDEX IF NOT EXISTS idx_aura_memberships_user
  ON aura.course_memberships (user_id, course_id);

CREATE INDEX IF NOT EXISTS idx_aura_faculty_assignments_faculty
  ON aura.faculty_assignments (faculty_id, course_id);

CREATE INDEX IF NOT EXISTS idx_aura_chapters_course
  ON aura.chapters (course_id, seq_order);

CREATE INDEX IF NOT EXISTS idx_aura_concepts_course_chapter
  ON aura.concepts (course_id, chapter_id);

CREATE INDEX IF NOT EXISTS idx_aura_prereqs_prereq_id
  ON aura.concept_prerequisites (prerequisite_concept_id);

CREATE INDEX IF NOT EXISTS idx_aura_resources_concept_tool
  ON aura.learning_resources (concept_id, tool_category, review_status);

CREATE INDEX IF NOT EXISTS idx_aura_assessments_course_phase
  ON aura.assessments (course_id, category, phase);

CREATE INDEX IF NOT EXISTS idx_aura_questions_pool_diff
  ON aura.question_bank (category, phase_pool, difficulty, review_status);

CREATE INDEX IF NOT EXISTS idx_aura_qcm_concept
  ON aura.question_concept_map (concept_id, question_id);

CREATE INDEX IF NOT EXISTS idx_aura_test_cases_question
  ON aura.programming_test_cases (question_id, is_private);

CREATE INDEX IF NOT EXISTS idx_aura_attempts_user_assessment
  ON aura.assessment_attempts (user_id, assessment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_attempts_user_concept
  ON aura.assessment_attempts (user_id, concept_id, phase);

CREATE INDEX IF NOT EXISTS idx_aura_responses_user_concept
  ON aura.question_responses (user_id, concept_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_code_subs_user_question
  ON aura.code_submissions (user_id, question_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_code_subs_expires
  ON aura.code_submissions (expires_at) WHERE source_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_aura_hint_logs_user_attempt
  ON aura.hint_usage_logs (user_id, attempt_id);

CREATE INDEX IF NOT EXISTS idx_aura_activity_logs_user_created
  ON aura.learning_activity_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_mastery_concept_status
  ON aura.learner_concept_mastery (concept_id, status);

CREATE INDEX IF NOT EXISTS idx_aura_mastery_evidence_user_concept
  ON aura.mastery_evidence (user_id, concept_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_mastery_history_user_concept
  ON aura.mastery_history (user_id, concept_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_playlists_user_status
  ON aura.playlist_instances (user_id, course_id, status);

CREATE INDEX IF NOT EXISTS idx_aura_playlist_activities_playlist
  ON aura.playlist_activities (playlist_id, seq_order);

CREATE INDEX IF NOT EXISTS idx_aura_aite_decisions_user_concept
  ON aura.aite_decisions (user_id, concept_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_aite_decisions_concept_arm
  ON aura.aite_decisions (concept_id, chosen_arm, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_aite_outcomes_decision
  ON aura.aite_outcomes (decision_id, outcome_type);

CREATE INDEX IF NOT EXISTS idx_aura_aite_eligibility_decision
  ON aura.aite_eligibility_logs (decision_id, is_eligible);

CREATE INDEX IF NOT EXISTS idx_aura_revisions_user_status_due
  ON aura.revision_schedules (user_id, status, due_at)
  WHERE status IN ('scheduled', 'due');

CREATE INDEX IF NOT EXISTS idx_aura_notifications_user_unread
  ON aura.notifications (user_id, created_at DESC)
  WHERE is_read = false;

CREATE INDEX IF NOT EXISTS idx_aura_announcements_course
  ON aura.announcements (course_id, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_aura_graph_outbox_pending
  ON aura.graph_outbox (created_at, id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_aura_system_audit_created
  ON aura.system_audit_logs (created_at DESC);

-- ---------------------------------------------------------------------
-- 5. Course-Scoped Faculty Analytics Views (security_invoker = true)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW aura.v_faculty_concept_mastery
WITH (security_invoker = true) AS
SELECT
  c.course_id,
  c.chapter_id,
  c.id AS concept_id,
  c.title AS concept_title,
  COUNT(m.user_id)::INT AS learner_count,
  ROUND(AVG(m.mastery_prob)::NUMERIC, 4) AS avg_mastery_prob,
  COUNT(*) FILTER (WHERE m.status = 'confirmed')::INT AS confirmed_count,
  COUNT(*) FILTER (WHERE m.status = 'eligible_for_confirmation')::INT AS eligible_count,
  COUNT(*) FILTER (WHERE m.status = 'needs_revision')::INT AS needs_revision_count,
  COUNT(*) FILTER (WHERE m.mastery_prob < 0.40)::INT AS below_40_count,
  COUNT(*) FILTER (WHERE m.mastery_prob >= 0.40 AND m.mastery_prob < 0.70)::INT AS band_40_69_count,
  COUNT(*) FILTER (WHERE m.mastery_prob >= 0.70 AND m.mastery_prob < 0.85)::INT AS band_70_84_count,
  COUNT(*) FILTER (WHERE m.mastery_prob >= 0.85)::INT AS band_85_plus_count
FROM aura.concepts c
LEFT JOIN aura.learner_concept_mastery m ON m.concept_id = c.id
WHERE aura.is_faculty_for_course(c.course_id)
GROUP BY c.course_id, c.chapter_id, c.id, c.title;

CREATE OR REPLACE VIEW aura.v_faculty_knowledge_gaps
WITH (security_invoker = true) AS
SELECT
  pi.course_id,
  pt.diagnosis_result,
  pi.target_concept_id,
  pi.current_concept_id AS remediation_concept_id,
  COUNT(*)::INT AS transition_count,
  COUNT(DISTINCT pi.user_id)::INT AS affected_learners,
  ROUND(AVG(pt.mastery_snapshot)::NUMERIC, 4) AS avg_mastery_at_gap
FROM aura.playlist_transitions pt
JOIN aura.playlist_instances pi ON pi.id = pt.playlist_id
WHERE pt.diagnosis_result IS NOT NULL
  AND aura.is_faculty_for_course(pi.course_id)
GROUP BY pi.course_id, pt.diagnosis_result, pi.target_concept_id, pi.current_concept_id;

CREATE OR REPLACE VIEW aura.v_faculty_intervention_effectiveness
WITH (security_invoker = true) AS
SELECT
  c.course_id,
  d.concept_id,
  d.chosen_arm AS arm_id,
  d.routing_mode,
  o.outcome_type,
  COUNT(*)::INT AS outcome_count,
  ROUND(AVG(o.reward)::NUMERIC, 4) AS avg_reward,
  ROUND(AVG(o.post_mastery - o.pre_mastery)::NUMERIC, 4) AS avg_mastery_delta,
  COUNT(*) FILTER (WHERE o.passed_threshold = true)::INT AS passed_count,
  ROUND(AVG(d.propensity)::NUMERIC, 4) AS avg_propensity
FROM aura.aite_decisions d
JOIN aura.concepts c ON c.id = d.concept_id
JOIN aura.aite_outcomes o ON o.decision_id = d.id
WHERE aura.is_faculty_for_course(c.course_id)
GROUP BY c.course_id, d.concept_id, d.chosen_arm, d.routing_mode, o.outcome_type;

CREATE OR REPLACE VIEW aura.v_faculty_revision_adherence
WITH (security_invoker = true) AS
SELECT
  c.course_id,
  rs.concept_id,
  rs.interval_day,
  COUNT(*)::INT AS scheduled_count,
  COUNT(*) FILTER (WHERE rs.status = 'completed')::INT AS completed_count,
  COUNT(*) FILTER (WHERE rs.status = 'missed')::INT AS missed_count,
  COUNT(*) FILTER (WHERE rs.status = 'due')::INT AS due_count,
  CASE
    WHEN COUNT(*) FILTER (WHERE rs.status IN ('completed', 'missed')) = 0 THEN NULL
    ELSE ROUND(
      COUNT(*) FILTER (WHERE rs.status = 'completed')::NUMERIC /
      COUNT(*) FILTER (WHERE rs.status IN ('completed', 'missed')),
      4
    )
  END AS adherence_rate
FROM aura.revision_schedules rs
JOIN aura.concepts c ON c.id = rs.concept_id
WHERE aura.is_faculty_for_course(c.course_id)
GROUP BY c.course_id, rs.concept_id, rs.interval_day;

GRANT SELECT ON
  aura.v_faculty_concept_mastery,
  aura.v_faculty_knowledge_gaps,
  aura.v_faculty_intervention_effectiveness,
  aura.v_faculty_revision_adherence
TO authenticated, service_role;
