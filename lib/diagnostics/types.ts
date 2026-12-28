export type DiagnosticOutcome =
  | 'prerequisite_gap'
  | 'target_concept_difficulty'
  | 'inconclusive'

export type PrereqDiagnosisStatus =
  | 'confirmed_gap'
  | 'mastered'
  | 'inconclusive'
  | 'needs_probe'

export interface PrerequisiteDiagnosisResult {
  concept_id: string
  title: string | null
  status: PrereqDiagnosisStatus
  mastery_prob: number | null
  evidence_count: number
  mastery_confidence: number
  is_stale: boolean
  raw_probe_count: number
  independent_probe_count: number
  passed_independent_probes: number
  failed_independent_probes: number
  skipped_probes: number
  conflicting_evidence: boolean
  needs_fresh_probe: boolean
  reason: string
}

export interface DiagnosticEvaluateResponse {
  user_id: string
  target_concept_id: string
  outcome: DiagnosticOutcome
  target_mastery_prob: number | null
  target_mastery_confidence: number
  target_is_weak: boolean
  confirmed_gap_concept_ids: string[]
  recommended_probe_concept_ids: string[]
  prerequisite_diagnoses: PrerequisiteDiagnosisResult[]
  reason: string
}
