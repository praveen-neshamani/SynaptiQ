export type PlaylistStatus =
  | 'active'
  | 'awaiting_confirmation'
  | 'completed'
  | 'escalated'
  | 'paused'

export type ActivityType =
  | 'video'
  | 'assessment'
  | 'intervention'
  | 'prerequisite_remediation'
  | 'confirmation'
  | 'revision'

export type RevisionIntervalDay = 1 | 3 | 5 | 7 | 14

export interface PlaylistStepResult {
  duplicate: boolean
  playlist: Record<string, unknown>
  currentActivity: Record<string, unknown> | null
  decision: {
    nextConceptId: string
    nextActivityType: ActivityType | null
    nextPlaylistStatus: PlaylistStatus
    masteryBand: string
    scheduleRevisionDay: RevisionIntervalDay | null
    notificationKind: string | null
    reason: string
  }
}

export interface RevisionCompleteResult {
  duplicate: boolean
  scheduleId: string
  conceptId: string
  score: number
  passed: boolean
  nextAction: 'advance_interval' | 'return_to_remediation'
  nextScheduleId: string | null
  nextIntervalDay: RevisionIntervalDay | null
  remediationPlaylistId: string | null
}
