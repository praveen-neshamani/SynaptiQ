export interface CypherStatement {
  statement: string
  parameters: Record<string, unknown>
}

export const PKG_CONSTRAINT_STATEMENTS = [
  'CREATE CONSTRAINT course_id IF NOT EXISTS FOR (n:Course) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT chapter_id IF NOT EXISTS FOR (n:Chapter) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT concept_id IF NOT EXISTS FOR (n:Concept) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT objective_id IF NOT EXISTS FOR (n:LearningObjective) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT resource_id IF NOT EXISTS FOR (n:LearningResource) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT assessment_id IF NOT EXISTS FOR (n:Assessment) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT question_id IF NOT EXISTS FOR (n:Question) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT intervention_id IF NOT EXISTS FOR (n:Intervention) REQUIRE n.id IS UNIQUE',
  'CREATE CONSTRAINT learner_id IF NOT EXISTS FOR (n:Learner) REQUIRE n.id IS UNIQUE',
] as const

export function buildOutboxCypher(event: {
  aggregate_type: string
  aggregate_id: string
  operation: string
  payload: Record<string, unknown>
}): CypherStatement | null {
  const { aggregate_type: type, aggregate_id: id, operation, payload } = event

  if (operation === 'DELETE') {
    const labelMap: Record<string, string> = {
      Course: 'Course',
      Chapter: 'Chapter',
      Concept: 'Concept',
      LearningObjective: 'LearningObjective',
      LearningResource: 'LearningResource',
      Assessment: 'Assessment',
      Question: 'Question',
      Intervention: 'Intervention',
    }
    if (type === 'ConceptPrerequisite') {
      return {
        statement:
          'MATCH (p:Concept {id: $prereqId})-[r:PREREQUISITE_OF]->(c:Concept {id: $conceptId}) DELETE r',
        parameters: {
          prereqId: payload.prerequisite_concept_id,
          conceptId: payload.concept_id,
        },
      }
    }
    const label = labelMap[type]
    if (!label) return null
    return {
      statement: `MATCH (n:${label} {id: $id}) DETACH DELETE n`,
      parameters: { id },
    }
  }

  switch (type) {
    case 'Course':
      return {
        statement:
          'MERGE (c:Course {id: $id}) SET c.code = $code, c.title = $title',
        parameters: {
          id: payload.id ?? id,
          code: payload.code ?? null,
          title: payload.title ?? null,
        },
      }
    case 'Chapter':
      return {
        statement:
          'MERGE (c:Course {id: $courseId}) MERGE (ch:Chapter {id: $id}) SET ch.seq_order = $seqOrder, ch.title = $title MERGE (c)-[:CONTAINS]->(ch)',
        parameters: {
          id: payload.id ?? id,
          courseId: payload.course_id,
          seqOrder: payload.seq_order ?? null,
          title: payload.title ?? null,
        },
      }
    case 'Concept':
      return {
        statement:
          'MERGE (ch:Chapter {id: $chapterId}) MERGE (co:Concept {id: $id}) SET co.course_id = $courseId, co.title = $title, co.concept_is_code = $isCode, co.concept_is_abstract = $isAbstract MERGE (ch)-[:CONTAINS]->(co)',
        parameters: {
          id: payload.id ?? id,
          courseId: payload.course_id,
          chapterId: payload.chapter_id,
          title: payload.title ?? null,
          isCode: Boolean(payload.concept_is_code),
          isAbstract: Boolean(payload.concept_is_abstract),
        },
      }
    case 'ConceptPrerequisite':
      return {
        statement:
          'MERGE (p:Concept {id: $prereqId}) MERGE (c:Concept {id: $conceptId}) MERGE (p)-[r:PREREQUISITE_OF]->(c) SET r.weight = $weight, r.rationale = $rationale, r.edge_version = $edgeVersion',
        parameters: {
          prereqId: payload.prerequisite_concept_id,
          conceptId: payload.concept_id,
          weight: Number(payload.weight ?? 1),
          rationale: payload.rationale ?? null,
          edgeVersion: Number(payload.edge_version ?? 1),
        },
      }
    case 'LearningObjective':
      return {
        statement:
          'MERGE (c:Concept {id: $conceptId}) MERGE (lo:LearningObjective {id: $id}) SET lo.statement = $statement, lo.bloom_level = $bloomLevel MERGE (c)-[:HAS_OBJECTIVE]->(lo)',
        parameters: {
          id: payload.id ?? id,
          conceptId: payload.concept_id,
          statement: payload.statement ?? null,
          bloomLevel: payload.bloom_level ?? null,
        },
      }
    case 'LearningResource':
      return {
        statement:
          'MERGE (c:Concept {id: $conceptId}) MERGE (lr:LearningResource {id: $id}) SET lr.tool_category = $toolCategory, lr.title = $title MERGE (c)-[:HAS_RESOURCE]->(lr)',
        parameters: {
          id: payload.id ?? id,
          conceptId: payload.concept_id,
          toolCategory: payload.tool_category ?? null,
          title: payload.title ?? null,
        },
      }
    default:
      return null
  }
}
