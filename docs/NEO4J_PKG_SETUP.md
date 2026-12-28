# Neo4j AuraDB Free — PKG Setup & Outbox Sync

PostgreSQL (`aura.concepts`, `aura.concept_prerequisites`, `aura.graph_outbox`) is the **source of truth**. Neo4j AuraDB Free stores the secondary curriculum graph and syncs idempotently from `aura.graph_outbox`. If Neo4j is paused or unconfigured, `/api/v1/pkg` falls back seamlessly to PostgreSQL.

## 1. Environment Variables (Server-Only)
Add these to `.env.local` (and Vercel later) once your free AuraDB instance is created:
```env
NEO4J_URI=neo4j+s://<instance-id>.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=<password>
NEO4J_DATABASE=neo4j
```
*(No extra npm package is required — `lib/pkg/neo4j.ts` uses Neo4j AuraDB Query API v2 over HTTPS `fetch`.)*

## 2. One-Time LPG Constraints (Run in Neo4j Browser / Workspace)
```cypher
CREATE CONSTRAINT course_id IF NOT EXISTS FOR (n:Course) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT chapter_id IF NOT EXISTS FOR (n:Chapter) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT concept_id IF NOT EXISTS FOR (n:Concept) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT objective_id IF NOT EXISTS FOR (n:LearningObjective) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT resource_id IF NOT EXISTS FOR (n:LearningResource) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT assessment_id IF NOT EXISTS FOR (n:Assessment) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT question_id IF NOT EXISTS FOR (n:Question) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT intervention_id IF NOT EXISTS FOR (n:Intervention) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT learner_id IF NOT EXISTS FOR (n:Learner) REQUIRE n.id IS UNIQUE;
```

## 3. Triggering Outbox Reconciliation
When signed in as `faculty` or `admin`, send:
```http
POST /api/v1/pkg/sync
```
Each pending row in `aura.graph_outbox` (`status = 'pending'`) is merged idempotently into Neo4j and marked `synced` (or increments `attempts` + `last_error`, moving to `failed` after 5 attempts).

## 4. Attaching Google Drive Video Links Later
When your generated videos are uploaded to Google Drive (shared as **Anyone with the link → Viewer**):
```sql
UPDATE aura.learning_resources
SET
  provider = 'external',
  external_ref = 'https://drive.google.com/file/d/<FILE_ID>/preview',
  review_status = 'approved'
WHERE id = 'vid-ch01-arrays-fundamentals';

INSERT INTO aura.graph_outbox (aggregate_type, aggregate_id, operation, payload, status)
VALUES (
  'LearningResource',
  'vid-ch01-arrays-fundamentals',
  'UPSERT',
  '{"id":"vid-ch01-arrays-fundamentals","concept_id":"arr-memory-indexing","tool_category":"video","title":"Arrays: Fundamentals"}'::jsonb,
  'pending'
);
```
*(Swap `provider = 'youtube'` and `external_ref = '<YOUTUBE_ID>'` anytime without changing the schema or PKG.)*
