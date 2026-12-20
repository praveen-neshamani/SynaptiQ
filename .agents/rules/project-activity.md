---
trigger: always_on
description: Require reading PROJECT_ACTIVITY.md at session start and keeping its activity ledger updated after changes.
---

# Project Context & Activity Rule

1. **Always read `PROJECT_ACTIVITY.md` first** at the start of any new session in this workspace before inspecting files or making edits. It is the canonical source of truth for SynaptiQ's directory layout, past changes, Supabase Auth/Storage setup, `VisualTracer`, and AITE Phase 1 invariants.
2. **Always update `PROJECT_ACTIVITY.md`** after completing any implementation, bug fix, schema update, or structural refactor:
   - Append a dated row to **Section 6 (Activity Log)** summarizing what changed and which files were touched.
   - Update **Sections 3–5** if directories, APIs, database schema, or setup requirements changed.
3. **Respect project guardrails** documented in `PROJECT_ACTIVITY.md` (no unprompted `git push` / Vercel deploys, emoji-free SVG UI, append-only `aite_events`, unseen-quiz-only mastery evaluation).
