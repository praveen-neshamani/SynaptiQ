# AURA --- Project Requirements and Development Handoff Specification

**Document purpose:** Provide the AI development agent with an
implementation-ready specification for evolving the existing SynaptiQ
codebase into AURA.\
**Pilot target:** 30--50 first-year college learners, with faculty
access.\
**Deployment decision:** Free-tier-first hosting for the pilot.\
**Status:** Consolidated requirements and engineering guardrails. Items
explicitly marked for agent proposal or approval must not be silently
assumed.

------------------------------------------------------------------------

## 1. Project Overview

### 1.1 Product definition

AURA is an adaptive learning management system that combines
conventional LMS capabilities with evidence-based personalized learning
and faculty-facing learning analytics.

Its two primary objectives are:

1.  **Personalized learning and concept mastery:** Adapt each learner's
    learning sequence according to estimated concept mastery, verified
    prerequisite gaps, assessment evidence and intervention
    effectiveness.
2.  **Faculty analytics:** Give faculty a reliable view of concept
    mastery, knowledge gaps, learner progress and intervention
    effectiveness.

AURA must be a practical, dependable learning platform. Do not add
speculative or unnecessarily futuristic features. Build on the existing
codebase and preserve working functionality wherever appropriate.

### 1.2 Core product distinction

The system must distinguish between:

-   A learner having a **prerequisite knowledge gap**.
-   A learner having difficulty understanding or applying the **current
    concept**.
-   An incorrect answer caused by a careless mistake, ambiguity or
    insufficient evidence.

An incorrect answer alone must never be treated as proof of a
prerequisite gap. Use targeted diagnostic questions and supporting
evidence. If the cause cannot be established, record the diagnosis as
inconclusive and gather more evidence.

### 1.3 Initial pilot

-   Audience: 30--50 first-year college learners, with faculty/admin
    users.
-   Initial subject: Data Structures and Algorithms (DSA).
-   The application must be accessible through a public HTTPS link.
-   Pilot infrastructure must use free tiers wherever possible.
-   The pilot must protect learner records and preserve assessment
    submissions through recoverable service interruptions.
-   Free infrastructure cannot guarantee zero downtime. Do not claim
    otherwise.

------------------------------------------------------------------------

## 2. Existing Codebase and Technology Direction

### 2.1 Existing stack to audit and reuse

The current project includes:

-   Next.js 14.2.35, App Router and route handlers.
-   TypeScript 5.
-   React 18.3.1.
-   Tailwind CSS 4.
-   Framer Motion 12.38.0.
-   NextAuth.js 4.24.13, with Google/GitHub OAuth and mock Credentials
    authentication.
-   Supabase JS 2.99.3, initialized in `lib/supabase.ts` but not yet
    used for application persistence.
-   OpenRouter integration in `lib/openrouter.ts`.
-   AxonBuddy AI tutor through `/api/explain`, currently using a Gemini
    Flash model.
-   Dynamic quiz generation and weak-concept detection through
    `/api/knowledge`.
-   face-api.js 0.22.2 for optional browser-side face/eye landmark
    tracking.
-   Judge0 CE integration through `/api/compile` and CodePlayground.
-   Vercel deployment configuration.
-   Static curriculum data in `lib/courseData.ts`,
    `lib/coursesRegistry.ts`, `lib/sortingSearching.ts` and
    `lib/treeGraphTraversals.ts`.
-   Existing student and faculty interfaces. Faculty analytics are
    currently presentational and must be connected to real backend data.

The agent must audit the repository before changing it. Verify current
files, dependencies, routes, components and actual runtime behaviour; do
not rely solely on this description.

### 2.2 Migration approach

Use **selective rebuild**, not a complete rewrite.

-   Preserve functional UI and modules where technically sound.
-   Rebuild weak or unsuitable modules only when justified.
-   For each replaced module, document what is being replaced, why, what
    functionality must be preserved and how the new module integrates.
-   Migrate static curriculum data progressively into database-backed
    APIs. Static TypeScript data may remain as seed/import data.
-   Do not delete existing course content or features without a
    migration and preservation plan.

### 2.3 Target architecture

-   **Next.js:** Frontend, authentication integration, role-based
    application APIs, request validation, application orchestration and
    database access.
-   **FastAPI:** Mastery estimation, diagnostic computation, AITE
    decisions, adaptive computation and AI orchestration.
-   **Supabase PostgreSQL:** Primary source of truth for users,
    curriculum records, learner records, assessments, submissions,
    mastery and progress. Use pgvector for embeddings and semantic
    retrieval.
-   **Neo4j:** Curriculum/prerequisite knowledge graph.
-   **OpenRouter:** LLM access.
-   **Judge0 CE:** Isolated code execution, subject to security and
    availability validation.
-   **YouTube:** Unlisted video embeds; store video IDs and metadata,
    not video files.

Next.js should act as the application backend-for-frontend (BFF).
FastAPI returns validated computation results; Next.js persists
application state. Do not assume cross-database atomic transactions.

### 2.4 Authentication direction

-   Initially retain NextAuth.js rather than introducing a second
    competing authentication system.
-   Replace mock credential handling with persistent user lookup and
    secure password handling.
-   Support Google/GitHub OAuth where configured.
-   Roles: student, faculty and admin.
-   Enforce authorization server-side.
-   NextAuth identity is not automatically a Supabase Auth identity.
    Implement and verify an explicit identity mapping before applying
    Supabase RLS policies based on user identity.
-   Keep Supabase service-role credentials server-side only.

------------------------------------------------------------------------

## 3. Development Principles and Agent Governance

1.  Audit the existing repository before implementation.
2.  Preserve existing working functionality unless a documented reason
    justifies replacement.
3.  Use modular, typed and testable code.
4.  Do not invent missing product decisions. Identify ambiguity and
    request approval when it affects architecture, data integrity,
    security, user experience or cost.
5.  Follow the finalized product and algorithm rules in this document.
6.  The agent may improve implementation details and tune parameters
    within the stated guardrails. Document the rationale and evidence
    for changes.
7.  Do not silently change the AITE algorithm, mastery principles, role
    permissions or learning progression rules.
8.  Propose the complete database schema and migrations for user
    approval before implementing migrations.
9.  Define critical API contracts in detail. The agent may design
    routine CRUD contracts consistently with the architecture.
10. Build the complete initial curriculum structure, then populate
    question banks and learning resources progressively.
11. Fully specify and implement the ten interactive tool categories in
    Section 12.
12. Use milestone-based progress reports at significant integration
    points.
13. A module is complete only when its acceptance criteria and
    documented functional, integration and security tests pass.
14. The implementation order may be optimized by the agent within the
    agreed development phases, but dependencies and approval gates must
    be respected.

------------------------------------------------------------------------

## 4. Traditional LMS and AURA Functional Scope

### 4.1 Traditional LMS capabilities

The platform must include:

-   Authentication and role-based access control.
-   Course and chapter management.
-   Learning resource and video management.
-   Assessment and question-bank management.
-   Assignment/submission support where applicable to the existing
    product scope.
-   Learner progress and learning history.
-   Faculty course and learner management.
-   Notifications and announcements.
-   Reporting and analytics.

### 4.2 AURA-specific capabilities

-   Concept-level mastery estimation.
-   Probabilistic Knowledge Graph (PKG).
-   Diagnostic assessment to distinguish prerequisite gaps from
    target-concept difficulty.
-   Dynamic adaptive learning playlist.
-   Adaptive Intervention Transition Engine (AITE).
-   Targeted remediation and alternative pedagogy.
-   Mastery confirmation and progression.
-   Spaced revision.
-   Faculty analytics for mastery, gaps, progress and intervention
    effectiveness.
-   Dynamic knowledge graph visualization.

### 4.3 Roles

**Student** - Access enrolled courses and learning resources. - Complete
assessments and interactive activities. - View own progress, mastery and
revision schedule. - Resume a learning session.

**Faculty** - Access assigned courses and learners only. - Review
learner progress, concept mastery and knowledge gaps. - View
intervention and assessment analytics. - Manage course resources and
assessments within permissions.

**Admin** - Manage users, roles and platform-level configuration. -
Manage course and platform records as authorized. - Access
administrative logs and system status.

------------------------------------------------------------------------

## 5. Initial Curriculum and Content Architecture

### 5.1 Curriculum hierarchy

Use:

`Course → Chapters → Concepts → Learning Objectives → Learning Resources and Assessments`

Concepts are the primary units for mastery tracking and must have
stable, unique IDs.

The curriculum must support:

-   Multiple prerequisites for a concept.
-   Branching prerequisite relationships.
-   Cross-chapter prerequisite relationships.
-   Concept relationships that do not necessarily follow chapter order.
-   Mapping of concepts to learning objectives, resources, questions,
    assessments and interventions.

Do not assume that chapter sequence equals prerequisite sequence.

### 5.2 Initial DSA course

Create exactly these ten initial chapters:

1.  Arrays
2.  Stack
3.  Queue
4.  Linked List
5.  Graph
6.  Graph Traversals
7.  Searching Algorithms
8.  Sorting Algorithms
9.  Two Pointers
10. Sliding Window

Each chapter targets four video segments:

1.  Fundamentals.
2.  Operations/Working.
3.  Time and Space Complexity.
4.  Applications and Problem Solving.

Target: 40 video segments. Store video metadata and YouTube IDs. Use
unlisted YouTube embeds where appropriate. Unlisted videos are not
guaranteed private or ad-free.

The content model must remain flexible enough to support concepts and
resources that do not fit a rigid four-video pattern.

------------------------------------------------------------------------

## 6. Probabilistic Knowledge Graph (PKG)

### 6.1 Graph model

Use a labelled property graph (LPG).

Initial node types:

-   Course
-   Chapter
-   Concept
-   LearningObjective
-   LearningResource
-   Assessment
-   Question
-   Intervention
-   Learner

Initial relationship types:

-   `CONTAINS`
-   `HAS_OBJECTIVE`
-   `PREREQUISITE_OF`
-   `HAS_RESOURCE`
-   `ASSESSES`
-   `HAS_INTERVENTION`
-   `ATTEMPTED`
-   `HAS_MASTERY`

Maintain two logical layers:

1.  **Curriculum graph:** Stable concepts, objectives, resources,
    assessments and prerequisite relationships.
2.  **Learner knowledge layer:** Learner-specific mastery and evidence
    references.

PostgreSQL remains the source of truth for learner records and mastery.
Neo4j stores the curriculum graph and graph relationships. Use stable
shared concept IDs.

The mastery estimator calculates mastery; do not create arbitrary graph
mutations to represent a learner's knowledge.

### 6.2 Diagnostic use

The Diagnostic Engine queries the graph for candidate prerequisites. A
graph relationship is a candidate for diagnosis, not proof that a
learner has a gap.

Only confirmed prerequisite gaps may trigger prerequisite remediation.

### 6.3 Graph visualization

Create a space/solar-system-inspired animated visualization:

-   Initially show independent floating concept nodes without invented
    connections.
-   When a prerequisite gap is confirmed, insert the relevant
    prerequisite node near the center.
-   Animate only actual graph relationships.
-   Show base-level video/resource names as node labels, not internal
    graph properties.
-   The visualization is a presentation layer. The LPG is the source of
    truth.
-   Respect reduced-motion preferences and provide usable non-animated
    behaviour.

------------------------------------------------------------------------

## 7. Mastery Estimator

### 7.1 Model

Implement an interpretable probabilistic/Bayesian mastery estimator.

-   Maintain a mastery probability in `[0,1]` for each learner-concept
    pair.
-   Record evidence and estimator/model versions.
-   Consider correctness, question difficulty, hint usage, response
    behaviour, code execution evidence and intervention outcomes where
    available.
-   Use LLM semantic evaluation for appropriate free-text explanations,
    grounded in learning objectives and rubrics.
-   Use embeddings for question/concept mapping and semantic retrieval.
-   Account for retention and time-based forgetting.
-   Avoid double-counting correlated evidence.
-   Do not allow an LLM to independently declare mastery.

Bayes' rule:

`P(K | E) = P(E | K)P(K) / [P(E | K)P(K) + P(E | not K)P(not K)]`

Exact priors and likelihood values are not finalized. The agent must
propose interpretable, configurable values and validate them before
treating them as calibrated.

### 7.2 Difficulty evidence weights

Use the following initial evidence-strength weights, not direct
additions to mastery:

  Difficulty     Correct response   Incorrect response
  ------------ ------------------ --------------------
  Easy                        0.5                  1.0
  Medium                      1.0                  0.7
  Difficult                   1.5                  0.4

These are configurable starting values and must be empirically
calibrated. Difficulty must be assigned independently. Repeated or
correlated questions must not be counted as independent evidence.

### 7.3 Hints

-   Correct with no hints: full positive evidence.
-   Correct with one hint: reduced positive evidence.
-   Correct with multiple hints: further reduced positive evidence.
-   Incorrect without hints: negative evidence.
-   Incorrect despite hints: potentially stronger negative evidence.
-   Distinguish a conceptual nudge from a hint that reveals the
    solution.
-   Apply hint adjustment once per attempt.

An illustrative adjustment is `W_h = exp(-lambda_h H)`. The coefficient
is not finalized and must be configurable and calibrated.

### 7.4 Response behaviour

Compare response time with an expected range for the concept and
question difficulty.

Supporting signals may include:

-   Repeated attempts and trial-and-error behaviour.
-   Hint usage.
-   Rapid guessing.
-   Code debugging and execution behaviour.

Long response time must not automatically reduce mastery. Avoid counting
the same behaviour through multiple correlated features.

### 7.5 Confidence

Collect confidence selectively, before submission:

-   During diagnostic assessments.
-   Periodically, such as every 3--5 questions.
-   During major evaluations.
-   When observed performance and learner confidence differ materially.

Use confidence to detect overconfidence/underconfidence and trigger
diagnosis. Confidence is not a direct mastery input.

### 7.6 Time decay and revision

Use a configurable forgetting function:

`P_t = P_inf + (P_0 - P_inf)e^(-lambda Δt)`

The decay rate may be concept-specific but must be calibrated from
evidence. Successful revision strengthens mastery evidence; failed
revision triggers practice or remediation.

### 7.7 Skipped questions

-   A skipped question is not an incorrect answer.
-   Log it separately.
-   Repeated skips may be a supporting difficulty/disengagement signal.
-   A single skip must not reduce mastery.

### 7.8 Mastery confirmation

A mastery probability of at least 85% makes a learner eligible for
confirmation; it does not automatically confirm mastery.

Confirmation requires:

-   Passing a confirmation assessment.
-   Independent problem-solving without excessive hints.
-   Demonstrated retention through spaced revision.

------------------------------------------------------------------------

## 8. Diagnostic Engine

The Diagnostic Engine must distinguish:

-   `prerequisite_gap`
-   `target_concept_difficulty`
-   `inconclusive`

Workflow:

1.  Detect evidence of difficulty.
2.  Ask targeted diagnostic questions.
3.  Evaluate prerequisite knowledge and current-concept understanding.
4.  If a prerequisite weakness is confirmed, identify relevant
    prerequisite concepts through the PKG.
5.  Reassess the prerequisite after remediation.
6.  Return to the target concept.
7.  If prerequisites are mastered but the target remains weak, use a
    different teaching approach for the target concept.
8.  If evidence is inconclusive, gather more evidence rather than
    forcing a diagnosis.

Responsibilities:

-   Diagnostic Engine identifies the likely cause.
-   PKG supplies candidate graph relationships.
-   AITE selects an eligible intervention.
-   Mastery Estimator estimates knowledge.
-   Guardrails control progression.

The LLM may support interpretation but must not independently insert
prerequisites or declare mastery.

------------------------------------------------------------------------

## 9. Adaptive Intervention Transition Engine (AITE)

### 9.1 Decision architecture

Use:

-   A deterministic hard eligibility/safety layer.
-   Contextual bandit: LinUCB.
-   Conservative deterministic fallback for cold start.
-   Contextual feedback and reward tracking.

Do not use static VARK learning-style routing.

Initial LinUCB settings:

-   `alpha = 0.50`
-   Warm-up threshold: 20 observations.
-   Discounted updates.
-   Discount factor configurable and calibrated empirically.
-   Twenty overall decisions do not imply sufficient evidence per arm or
    context.

### 9.2 Four-stage decision pipeline

1.  Hard eligibility and safety.
2.  Cold-start routing.
3.  Context vector and scoring.
4.  Tie-breaking and decision logging.

Cold-start tiers:

-   **Tier 0:** Fewer than 3 observations --- deterministic
    mastery-based routing.
-   **Tier 1:** 3--19 observations --- cohort/concept priors and
    conservative exploration; where eligible, include at least one
    active/diagnostic arm every three steps.
-   **Tier 2:** 20 or more observations --- full contextual bandit
    selection among eligible arms.

Context vector includes:

-   Mastery.
-   Calibration gap.
-   Error streak.
-   Hint ratio.
-   Normalized response time.
-   `concept_is_code`.
-   `concept_is_abstract`.
-   Session turns.
-   Audio capability.
-   Recent-arm indicators.

Score: LinUCB score + warm cohort prior − fatigue penalty.

Within a configured tie epsilon, prefer the less-recently-used arm.

Log:

`{user_id, concept_id, context_x, eligible_arms, chosen_arm, propensity, routing_mode, timestamp}`

Retain propensity and decision information for inverse propensity
scoring (IPS) and doubly robust (DR) evaluation.

### 9.3 Rewards

Primary reward: - Improvement in mastery/comprehension accuracy after
intervention.

Secondary: - Delayed retention and transfer.

Small negative signals: - Rapid skip, abandonment or rage quit.

Never optimize clicks, time-on-page or completion alone.

### 9.4 Eligibility and safety examples

Eligibility must be deterministic and logged.

-   **Simulator:** Requires a supported concept visual/state model.
-   **Flashcards:** Suitable for atomic facts, properties and
    complexity; not a substitute for first-time deep synthesis.
-   **AI Tutor:** Requires quota/latency availability and guardrails.
-   **Game-Based Learning:** Requires suitable quest content; veto under
    high frustration or strict exam mode.
-   **Program Execution Tracer:** Requires a code/algorithm artifact and
    safe execution support.
-   **Solved Examples:** Requires a worked trace; prioritize or allow
    when mastery is below 0.65.
-   **Spot Errors / Fill Missing Code:** Requires a code artifact and
    mastery at least 0.35; veto for unseen novices.
-   **Podcast:** Requires prepared audio, learner audio capability and
    adequate bandwidth; veto during active coding.
-   **Text-Based Learning:** Requires reading content plus 4--5
    questions; veto under severe reading fatigue or repeated bounce.
-   **Feynman Technique:** Requires microphone/NLP readiness and a
    previously seen concept; mastery at least 0.55; veto for an unseen
    concept or acute low-confidence dip.

Additional guardrails:

-   Same-arm cooldown: 2 turns, except mandatory retry.
-   Maximum 2 consecutive passive arms (Podcast, Text, Solved Example).
-   If the eligible set is empty, use an eligible AI Tutor or Text
    fallback. Never bypass eligibility.

### 9.5 Mastery-based routing

  -----------------------------------------------------------------------
  Mastery                             Preferred intervention direction
  ----------------------------------- -----------------------------------
  Below 40%                           Fundamentals video; Text and/or
                                      Podcast; reassess. Insert
                                      prerequisite content only after
                                      confirming a prerequisite gap.

  40--69%                             Simulator, AI Tutor or Game-Based
                                      Learning; reassess.

  70--84%                             Practice problems, Program
                                      Execution Tracer, Spot Errors or
                                      Fill Missing Code.

  85% or above                        Eligible for confirmation,
                                      flashcards and spaced revision; not
                                      automatically mastered.
  -----------------------------------------------------------------------

### 9.6 Spaced revision

Initial schedule: Day 1, 3, 5, 7 and 14.

A failed review returns the learner to practice/remediation. A
successful review updates mastery evidence and the next schedule.

------------------------------------------------------------------------

## 10. Adaptive Learning Playlist and Mastery Progression

### 10.1 Orchestration flow

1.  Enter a concept and load objectives, resources and prerequisites.
2.  Estimate current mastery.
3.  Select an activity through mastery policy and AITE.
4.  Assess and capture correctness, hints, response time, confidence and
    code evidence where applicable.
5.  Diagnose the cause of difficulty.
6.  Adapt: insert prerequisite remediation only when confirmed;
    otherwise teach the target concept through an alternative approach.
7.  Reassess and update mastery.
8.  Progress or continue remediation.
9.  Schedule spaced revision after confirmation.

### 10.2 Responsibilities

-   Playlist orchestrates the learning flow.
-   Mastery Estimator calculates mastery.
-   Diagnostic Engine identifies the cause of difficulty.
-   PKG supplies prerequisite relationships.
-   AITE selects eligible interventions.
-   Assessment Engine evaluates responses.

### 10.3 Required behaviours

-   Dynamic next activity.
-   Confirmed prerequisite insertion.
-   Alternative pedagogy when prerequisites are mastered.
-   Adaptive assessment selection.
-   Reassessment and mastery-based progression.
-   Revision scheduling.
-   Complete activity and transition history.
-   Resume from the last valid persisted state.

------------------------------------------------------------------------

## 11. Assessment Engine

Exactly five assessment categories:

1.  **Objective:** MCQ, multi-select and true/false.
2.  **Programming:** Code writing and execution.
3.  **Application:** Scenario-based and problem-solving questions.
4.  **Diagnostic:** Prerequisite gaps and conceptual misunderstandings.
5.  **Adaptive:** Question selection based on mastery and performance.

Do not create a separate descriptive assessment category.

Integrations:

-   Question Bank.
-   LLM Semantic Evaluator.
-   Code Execution Environment.
-   Mastery Estimator.
-   PKG.
-   AITE.

Requirements:

-   Every question maps to one or more concepts.
-   Questions have difficulty and assessment metadata.
-   Diagnostic questions distinguish prerequisite gaps from
    target-concept difficulty.
-   Programming questions are evaluated through execution and test
    cases.
-   Semantic evaluation is grounded in learning objectives and rubrics.
-   Assessment outcomes are persisted as mastery evidence.
-   Preserve submissions before calling downstream services.

------------------------------------------------------------------------

## 12. Interactive Learning Tools

Implement exactly ten tool categories:

1.  Simulator.
2.  Flashcards.
3.  AI Tutor.
4.  Game-Based Learning.
5.  Program Execution Tracer.
6.  Solved Examples.
7.  Code Debugging and Completion --- two modes: Spot Errors and Fill
    Missing Code.
8.  Podcast.
9.  Text-Based Learning.
10. Feynman Technique.

Each tool must have a clear purpose, supported concept types,
input/output contract, eligibility rules, assessment/evidence capture
and error states.

Do not create additional top-level tool categories. Spot Errors and Fill
Missing Code are two modes of one category.

------------------------------------------------------------------------

## 13. AI Model Architecture

### 13.1 Multi-model approach

Use task-specific models rather than forcing all tasks through one
model.

Implement three-level fallback:

1.  Primary approved model.
2.  Approved secondary model.
3.  Deterministic fallback or controlled unavailable state.

Centralize prompts and model configuration in FastAPI. Keep secrets
server-side.

### 13.2 Retrieval and grounding

-   Use Supabase PostgreSQL + pgvector for embeddings and semantic
    retrieval.
-   Use Neo4j for prerequisite graph relationships.
-   Ground tutor responses and semantic evaluations in course content,
    learning objectives and approved resources.
-   Do not let an LLM independently alter curriculum relationships or
    mastery.

### 13.3 Validation and safety

-   Validate model outputs with Pydantic/schema checks.
-   Validate against learner/course context and application rules.
-   Reject malformed or unsupported outputs.
-   Protect against prompt injection in retrieved content and learner
    inputs.
-   Minimize personal data sent to model providers.
-   Apply token limits, request limits and bounded retries.
-   Cache reusable non-personalized content where safe.
-   Stream tutor responses where appropriate.
-   Faculty must be able to review AI-generated assessment content.

Do not introduce a complex model experimentation platform initially. Use
manual verification, faculty feedback and practical evaluation logs.

------------------------------------------------------------------------

## 14. Database Architecture and Approval Gate

### 14.1 Database approach

Use a hybrid relational + JSONB design in PostgreSQL.

Logical entity groups include:

**Identity and access** - Users, roles, role assignments, course
memberships and faculty assignments.

**Curriculum** - Courses, chapters, concepts, learning objectives,
resources and mappings.

**Assessment** - Assessments, questions, options, answers,
question-concept mappings, programming test cases and
assessment-question mappings.

**Learning evidence** - Assessment attempts, question responses, code
submissions, hint usage and learning activity logs.

**Mastery** - `learner_concept_mastery` - `mastery_evidence` -
`mastery_history` - `mastery_model_versions`

**Playlist** - Learning sessions, playlist instances, playlist
activities, learner learning state and playlist transition history.

**AITE** - Intervention definitions, decisions, outcomes, model versions
and eligibility logs.

**Revision** - Revision schedules, attempts and notifications.

**Faculty analytics** - SQL views and queries first. Use materialized
views or caching only when justified by measured performance.

### 14.2 Database governance

The agent must propose a complete schema, including:

-   Tables and fields.
-   Primary and foreign keys.
-   Unique and check constraints.
-   Indexes.
-   Relationships.
-   RLS policies and access patterns.
-   Migration and seed strategy.
-   Retention and deletion rules.
-   PostgreSQL-to-Neo4j synchronization strategy.

**Mandatory approval gate:** The user must review and approve the
proposed schema before the agent implements database migrations. Do not
create or apply production migrations before approval.

### 14.3 PostgreSQL and Neo4j consistency

-   PostgreSQL is the source of truth for learner and application
    records.
-   Neo4j stores curriculum graph data.
-   Use a transactional outbox/reconciliation pattern for graph
    synchronization where needed.
-   Do not assume a distributed atomic transaction across PostgreSQL and
    Neo4j.
-   Graph unavailability must not corrupt PostgreSQL state.

------------------------------------------------------------------------

## 15. API and Backend Architecture

### 15.1 API conventions

-   REST/JSON for standard APIs.
-   SSE for streaming where appropriate.
-   Version application APIs under `/api/v1`.
-   Typed request and response validation.
-   Standardized errors.
-   HTTPS.
-   UTC timestamps.
-   Correlation IDs and structured logs.
-   Short-lived service credentials.
-   Bounded retries and idempotency for retryable operations.
-   OpenAPI documentation for FastAPI.
-   Lightweight background jobs only where needed.

### 15.2 Next.js API groups

Define and document critical contracts for:

-   `/api/auth/*`
-   `/api/v1/courses`
-   `/api/v1/concepts`
-   `/api/v1/assessments`
-   `/api/v1/submissions`
-   `/api/v1/mastery`
-   `/api/v1/playlist`
-   `/api/v1/interventions`
-   `/api/v1/pkg`
-   `/api/v1/faculty/analytics`
-   `/api/v1/revisions`
-   `/api/v1/tutor`

The agent may define routine CRUD contracts consistently, but must
specify critical adaptive, assessment, submission and mastery contracts
in detail.

### 15.3 Internal FastAPI endpoints

Provide internal, authenticated endpoints for:

-   Mastery calculation.
-   Diagnostic evaluation.
-   Intervention eligibility and selection.
-   Next activity computation.
-   Intervention reward/outcome updates.
-   AI tutor and semantic evaluation orchestration.

FastAPI must not become an alternate source of truth for application
records. Next.js persists validated results in PostgreSQL.

------------------------------------------------------------------------

## 16. Frontend Architecture and UX

### 16.1 Student workspace

Preserve the existing student workspace where functional:

-   Top navigation.
-   Main dynamic learning area.
-   Right-side Knowledge Graph and Code Lab tabs.
-   Interactive tools area.
-   AITE-selected activity highlighted.
-   Relevant tools shown first, with expandable "View All Tools".
-   Collapsible AI Tutor panel.
-   Progress and mastery visualization.
-   Course and concept prerequisites in the PKG.

Do not redesign the whole application without a documented reason.

### 16.2 Camera and attention tracking

-   Camera OFF by default.
-   Explicit opt-in consent.
-   Browser-side face-api.js processing only.
-   No webcam uploads or recording.
-   Provide pause and stop controls.
-   Stop tracking at session end.
-   Attention signals must not be used as direct mastery evidence.
-   Keep the widget small and collapsible near navigation.
-   Provide a usable experience when camera access is denied or
    unavailable.

### 16.3 Faculty analytics

Existing faculty analytics are presentational and must be integrated
with real backend data and refreshed as needed.

Required information:

-   Concept mastery distribution.
-   Learner knowledge gaps.
-   Learner progress and progression timeline.
-   Assessment performance.
-   Intervention history and effectiveness.
-   Filters by course, chapter, concept and learner, subject to
    permissions.
-   Loading, error and empty states.

Do not display fabricated analytics or hardcoded sample values as real
results.

### 16.4 State and responsiveness

-   Responsive-first design.
-   Preserve existing colour/theme direction.
-   Use React state and Context where appropriate.
-   Use TanStack Query for server-state fetching/caching where
    justified.
-   Support reduced motion.
-   Notifications should focus on spaced revision and meaningful
    course-progress milestones.

------------------------------------------------------------------------

## 17. Security, Privacy and Reliability

### 17.1 Authentication and authorization

-   Persistent user management.
-   Secure password hashing.
-   Server-side RBAC.
-   Students access only their own records.
-   Faculty access only assigned courses and learners.
-   Admin access is explicitly authorized.
-   Supabase RLS is required where applicable, with verified identity
    mapping.
-   Service-role keys must never be exposed to clients.

### 17.2 AI and application security

-   Validate all inputs server-side.
-   Apply database constraints, indexes and transactions.
-   Keep API keys server-side.
-   Minimize learner context sent to AI providers.
-   Apply prompt-injection protections and structured output validation.
-   Add rate limits and request limits.
-   Maintain versioned mastery evidence and audit trails.
-   Do not accept arbitrary LLM mastery probabilities.
-   Do not allow AI alone to insert prerequisites or declare mastery.

### 17.3 Code execution

-   Never execute learner code inside the Next.js or FastAPI application
    process.
-   Use an isolated execution environment.
-   Apply time, memory, network and source-size restrictions.
-   Validate supported languages.
-   Hide private test cases.
-   Rate-limit submissions.
-   Treat execution output as untrusted.
-   Avoid indefinite source retention.
-   Preserve submissions when execution services fail.

### 17.4 Privacy

-   Collect minimum necessary data.
-   Explain data collection and purpose.
-   Obtain explicit camera consent.
-   Do not upload or record webcam frames.
-   Define data retention and deletion processes.
-   Minimize personally identifiable information sent to LLM providers.
-   Enforce faculty access scope.

### 17.5 Initial performance targets

These are engineering targets to validate, not guarantees from free
hosting:

-   Normal API P95: below 500 ms.
-   Database read P95: below 300 ms.
-   Adaptive next activity P95: below 1 second, excluding external AI.
-   Typical AI tutor response: below 8 seconds where provider conditions
    permit.
-   PKG visualization: 60 FPS on supported devices.
-   Largest Contentful Paint: below 2.5 seconds on representative
    conditions.
-   Critical assessment submissions silently lost: zero.

### 17.6 Failure handling

-   OpenRouter failure: preserve input, bounded retry and fallback.
-   FastAPI failure: no corrupt state; recoverable retry and
    deterministic safe fallback where possible.
-   Judge0 failure: preserve submission and report execution
    unavailability.
-   Supabase failure: show explicit failure; never claim unsaved data
    was saved.
-   Network loss: recoverable input and resume from persisted state.
-   Invalid AI output: reject and fall back.
-   Revision notification failure: retain schedule and retry.

### 17.7 Backup and recovery

-   Back up PostgreSQL and Neo4j.
-   Test restoration.
-   Maintain migration history.
-   Target RPO of at most 24 hours and RTO of at most 8 hours where the
    selected free services and manual recovery process make this
    achievable. If a free provider cannot support these targets,
    document the limitation and obtain approval.
-   Verify backups monthly and before the pilot.
-   Do not assume free-tier providers offer automatic backup or
    point-in-time recovery.

### 17.8 Logging

Log:

-   Authentication failures.
-   Assessment submissions and outcomes.
-   Mastery updates and evidence references.
-   Diagnostics.
-   AITE decisions and outcomes.
-   AI errors and latency.
-   Code execution events.
-   Database failures.
-   Revision scheduling and notification outcomes.

Adaptive logs should include learner ID, concept ID, mastery
before/after, evidence ID, diagnosis, eligible interventions, chosen
intervention, routing mode, model/configuration version and timestamp.

Never log secrets, access tokens or unnecessary personal data.

------------------------------------------------------------------------

## 18. Evaluation and Validation

### 18.1 Mastery evaluation

Measure:

-   Prediction accuracy against independent confirmation.
-   Brier score.
-   Calibration.
-   False mastery rate.
-   Progression consistency.
-   Retention prediction.

### 18.2 Diagnostic evaluation

Measure precision, recall, F1 and false prerequisite detection.
Evaluation data must include:

-   True prerequisite gap.
-   Target-concept difficulty.
-   Careless mistake.
-   Inconclusive case.

### 18.3 AITE evaluation

Measure:

-   Learning gain.
-   Intervention effectiveness.
-   Delayed retention.
-   Completion and abandonment.
-   Intervention diversity.
-   Eligibility violations.
-   Contextual regret.

Compare LinUCB with a deterministic baseline. Evaluate cold-start
separately and report results by concept, mastery and context. Use
logged propensities for IPS/DR offline evaluation.

### 18.4 Adaptive playlist scenarios

Test:

-   Low mastery.
-   Confirmed prerequisite gap.
-   Prerequisites mastered but target concept difficult.
-   Improvement after intervention.
-   Failed confirmation.
-   Passed confirmation and revision scheduling.
-   Failed spaced revision.
-   Session resume.

### 18.5 Educational pilot comparison

Compare fixed-sequence learning with AURA adaptive learning using the
same objectives, resources, assessment difficulty and approximate
duration.

Measure:

-   Learning gain.
-   Delayed retention.
-   Application/problem-solving.
-   Time to confirmed mastery.
-   Persistent knowledge gaps.

Use a pre-test baseline and an appropriate comparison design. A 30--50
learner pilot is useful for feasibility and early evidence but does not
guarantee statistical power. Report sample size and limitations
honestly.

### 18.6 Initial proposed targets

-   Mastery Expected Calibration Error (ECE): at most 0.10.
-   Brier score: better than the agreed baseline.
-   Diagnostic F1: at least 0.80.
-   False prerequisite detection: at most 10%.
-   AITE hard eligibility violations: zero.
-   Adaptive transition correctness: at least 99%.
-   PKG prerequisite accuracy: at least 95% on expert-reviewed test
    cases.
-   Unauthorized access test cases: 100% rejected.
-   Critical assessment data loss: zero.

Validate targets against the pilot dataset and document limitations.

------------------------------------------------------------------------

## 19. Deployment Requirements --- Free-Tier-First Pilot

### 19.1 Final hosting decision

**The 30--50 learner pilot must use free hosting wherever possible.** Do
not assume a paid subscription, paid database tier or paid monitoring
service.

This is a controlled college pilot, not an enterprise high-availability
deployment. The system must still protect learner data, preserve
submissions, recover from service interruptions and provide a usable
public link.

Free hosting cannot guarantee zero downtime or uninterrupted service. Do
not promise failure-free operation.

### 19.2 Provisional provider stack

The following is the recommended starting stack. The agent must verify
current terms, quotas and eligibility at implementation time before
finalizing provider choices.

  -----------------------------------------------------------------------
  Component               Provisional free-tier   Limitations to verify
                          option                  
  ----------------------- ----------------------- -----------------------
  Next.js frontend        Vercel Hobby, only if   Hobby eligibility,
                          pilot use complies with usage caps and no
                          plan terms              production SLA

  FastAPI backend         Render Free or an       Sleep/cold starts,
                          eligible Railway free   CPU/RAM, execution
                          offering                hours and usage limits

  PostgreSQL + pgvector   Supabase Free           Database/storage
                                                  limits, inactivity
                                                  pause, backup
                                                  limitations

  Knowledge Graph         Neo4j AuraDB Free       Resource limits,
                                                  availability and backup
                                                  limitations

  AI services             OpenRouter free models  Model availability,
                          where available         quotas, rate limits,
                                                  latency and changing
                                                  terms

  Code execution          Existing Judge0 CE      Endpoint availability,
                          integration             quota, terms, queue and
                                                  latency

  Source control/CI       GitHub and              Secret protection and
                          provider-connected      build/deployment limits
                          deployment              
  -----------------------------------------------------------------------

Vercel Hobby has personal/non-commercial eligibility restrictions. The
agent must verify that the college pilot qualifies before selecting it.
If not, propose a compliant free alternative and request approval.

Do not assume that a free tier is suitable merely because it exists.
Record the provider's actual limits and the effect on the pilot.

### 19.3 Target deployment architecture

`Learners/Faculty → HTTPS Next.js frontend → Next.js application APIs/BFF → FastAPI adaptive services → Supabase PostgreSQL + pgvector / Neo4j AuraDB / OpenRouter / Judge0`

Responsibilities:

-   Next.js: frontend, authentication integration, RBAC, application
    APIs, validation, orchestration and PostgreSQL persistence.
-   FastAPI: mastery, diagnostics, AITE, adaptive computation and AI
    orchestration.
-   Supabase: primary source of truth for learner and application
    records.
-   Neo4j: curriculum and prerequisite graph.
-   OpenRouter: AI model access.
-   Judge0: isolated code execution.

### 19.4 Required resilience behaviour

-   PostgreSQL remains the source of truth for learner accounts,
    assessment submissions, mastery and progress.
-   Neo4j is a secondary graph service. If it is unavailable, core
    learning must continue using prerequisite relationships stored in
    PostgreSQL.
-   FastAPI must be stateless. Do not persist important state to its
    local filesystem.
-   Save assessment submissions to PostgreSQL before downstream AI,
    mastery or graph operations.
-   A backend cold start or temporary outage must not lose submitted
    answers or code.
-   If AI fails, use deterministic fallback behaviour and preserve
    learner progress.
-   If Judge0 fails, preserve the code submission and show a recoverable
    execution error.
-   Do not use automated keep-alive requests to evade provider sleep
    policies.

The agent must test whether a separate FastAPI service is viable under
free-tier constraints. If cold starts or resource limits make the pilot
unreliable, the agent may propose moving suitable computation into
Next.js server-side routes. Obtain approval before changing the agreed
architecture.

### 19.5 Data protection and recovery

-   Schedule PostgreSQL logical exports to a separate access-controlled
    location where free storage is available.
-   Export Neo4j curriculum nodes and relationships regularly.
-   Test PostgreSQL restoration and Neo4j rebuilding from exports before
    pilot launch.
-   Use database transactions and idempotent submission APIs to prevent
    duplicate or lost assessment records.
-   Document restart, restore, reconnect and session-resume procedures.
-   Keep all secrets in provider secret stores or server-side
    environment variables.
-   Never expose database service-role keys or AI credentials in
    frontend code or GitHub.
-   Do not rely on Supabase Free or Neo4j AuraDB Free for backup
    guarantees they do not provide.

### 19.6 Performance and free-tier quota management

-   Test 50 simulated concurrent learners.
-   Test simultaneous assessment submissions.
-   Test concurrent adaptive playlist requests and faculty analytics.
-   Apply timeouts, bounded retries, rate limits and concurrency limits.
-   Limit AI context size, token usage and calls per learner.
-   Cache static course and curriculum data where appropriate.
-   Avoid unnecessary polling and repeated graph queries.
-   Monitor database size, API usage, backend memory, provider quotas
    and AI usage.
-   Provide clear loading, retry and service-unavailable states.
-   Ensure learners can resume from the last successfully saved state.
-   When a provider reaches a free-tier limit, show a recoverable
    message and preserve learner work.

### 19.7 Monitoring and operational readiness

Use lightweight free-tier monitoring where possible:

-   Backend liveness and readiness endpoints.
-   Frontend/backend error logging.
-   API latency and failure-rate tracking.
-   Database connection and storage monitoring.
-   AI provider failure and rate-limit logging.
-   Alerts for service unavailability and approaching usage limits.
-   Manual recovery and rollback instructions.

Do not introduce expensive monitoring infrastructure or a complex
distributed observability stack for this pilot.

### 19.8 Deployment phases

1.  **Development:** Build and test locally with independently
    configurable services.
2.  **Staging:** Deploy components using free tiers and test real
    integrations.
3.  **Hardening:** Complete load tests, backup/restore tests, outage
    simulations and security checks.
4.  **Pilot release:** Freeze risky changes, publish the HTTPS link and
    onboard 30--50 learners.
5.  **Pilot monitoring:** Track availability, errors, learner progress,
    usage and provider limits.

### 19.9 Mandatory pilot acceptance gates

Do not begin the public pilot until:

-   The public HTTPS link works on student devices and college networks.
-   Student, faculty and admin authentication and permissions are
    verified.
-   A 50-user concurrency test is completed without critical data loss.
-   Assessment submissions persist correctly during service
    interruptions.
-   FastAPI cold-start and restart behaviour are tested.
-   Neo4j outage does not block core learning or corrupt learner
    records.
-   AI timeout, quota exhaustion and provider failure fallbacks are
    tested.
-   Judge0 timeout, failure and recovery are tested.
-   PostgreSQL and Neo4j backup restoration is successfully tested.
-   Learner sessions resume from saved progress after reconnecting.
-   Faculty analytics display actual persisted data, not mock data.
-   The complete learner journey is tested: login → course → learning →
    assessment → adaptation → mastery → revision.
-   Usage limits, provider terms and free-tier eligibility are verified.
-   Pilot support and emergency recovery instructions are documented.

### 19.10 Deployment governance

-   Do not assume paid hosting, paid database tiers or paid monitoring.
-   Do not select a provider solely because it offers a free tier.
-   Perform a deployment proof-of-concept for Next.js, FastAPI, Supabase
    and Neo4j.
-   Document each service's quota, sleep behaviour, storage limits,
    backup limitations, regional availability and recovery process.
-   Obtain approval before introducing a paid service or changing the
    agreed architecture.
-   Keep the architecture portable so services can be upgraded or
    migrated later without rewriting the entire application.
-   Verify OpenRouter model availability and Judge0 endpoint terms; free
    hosting does not mean these external services are free.
-   If a service requires payment, identify it and request approval
    before use.

------------------------------------------------------------------------

## 20. Development Execution Plan

The agent should propose a detailed task breakdown after repository
audit. The following high-level phases define dependencies, not a rigid
internal task order.

1.  Repository audit and technical debt assessment.
2.  Architecture confirmation and database schema proposal.
3.  User approval of schema and migration plan.
4.  Persistent authentication, roles and access control.
5.  Curriculum data model and initial DSA content.
6.  Assessment engine and submission persistence.
7.  Mastery estimator and evidence history.
8.  Diagnostic engine and PKG integration.
9.  AITE eligibility, cold start, LinUCB and decision logging.
10. Adaptive playlist and revision workflow.
11. Ten interactive tool categories.
12. Student frontend integration.
13. Faculty analytics integration and UI refresh.
14. Security, privacy, reliability and automated testing.
15. Staging deployment on approved free tiers.
16. Load, failure, backup and restore testing.
17. Pilot readiness review and public release.

At significant integration milestones, report:

-   What was completed.
-   Files/modules changed.
-   Tests run and results.
-   Known limitations and risks.
-   Decisions requiring user approval.
-   Next milestone.

------------------------------------------------------------------------

## 21. Agent Rules and Definition of Done

### 21.1 Non-negotiable agent rules

-   Build on the existing repository; do not replace it wholesale.
-   Do not remove existing functionality without documenting the
    replacement and preservation plan.
-   Do not invent curriculum relationships, mastery results or faculty
    analytics.
-   Do not treat every wrong answer as a prerequisite gap.
-   Do not bypass AITE eligibility rules.
-   Do not let an LLM independently declare mastery or mutate the
    prerequisite graph.
-   Do not treat skipped questions as incorrect.
-   Do not use attention tracking as mastery evidence.
-   Do not expose secrets or learner data.
-   Do not claim a submission succeeded until persistence is confirmed.
-   Do not apply database migrations before schema approval.
-   Do not introduce paid infrastructure without approval.
-   Do not claim zero downtime from free-tier hosting.

### 21.2 Module completion criteria

A module is complete only when:

-   Its functional requirements are implemented.
-   Its API and data contracts are documented.
-   Unit tests pass.
-   Relevant integration tests pass.
-   Role and data-access tests pass.
-   Failure and recovery behaviour is tested.
-   UI loading, empty and error states are implemented where applicable.
-   Logs and version information are available for critical adaptive
    decisions.
-   No critical data-integrity or security issue remains open.

### 21.3 Project completion criteria

AURA is ready for the college pilot when:

-   The core LMS workflows function with persistent data.
-   The initial DSA course structure is available.
-   Assessments and submissions persist reliably.
-   Mastery, diagnosis, AITE and adaptive playlist operate according to
    the specified guardrails.
-   The ten interactive tool categories are integrated appropriately.
-   Faculty analytics use actual backend data.
-   Authentication, RBAC, RLS and privacy controls are verified.
-   Failure fallbacks and backup restoration are tested.
-   The public deployment passes the pilot acceptance gates.
-   Known free-tier limitations are documented and accepted.
-   The end-to-end learner journey is rehearsed with representative
    student devices and college network conditions.

------------------------------------------------------------------------

## 22. Open Decisions Requiring Agent Proposal or User Approval

The following are intentionally not silently finalized:

1.  Complete physical database schema, indexes, constraints and RLS
    policies --- agent proposes; user approves before migrations.
2.  Exact provider selection and free-tier eligibility --- agent
    verifies current terms and proposes; user approves.
3.  FastAPI hosting choice versus moving suitable computation into
    Next.js server routes --- agent tests and proposes; user approves
    any architecture change.
4.  Exact Neo4j synchronization and reconciliation implementation ---
    agent proposes.
5.  Mastery estimator priors, likelihoods, hint coefficient and
    forgetting-rate calibration --- agent proposes and validates with
    evidence.
6.  Exact AI model choices and fallback models --- agent verifies
    availability, terms and limits.
7.  Judge0 deployment/endpoint strategy --- agent validates endpoint
    reliability, quotas and security before pilot.
8.  Backup destination and practical RPO/RTO under free-tier constraints
    --- agent proposes and tests.
9.  Final pilot evaluation protocol and statistical analysis --- agree
    before collecting pilot data.

**Do not block unrelated implementation while waiting for decisions that
are not yet dependencies. Do block migrations, paid-service activation
and material architecture changes until the required approval is
obtained.**
