export type InterventionModality =
  | 'video'
  | 'simulation'
  | 'visual_tracer'
  | 'flashcards'
  | 'compiler'
  | 'ai_tutor'

export type QuizPhase = 'pre' | 'post' | 'delayed'

export type QuestionDifficultyType =
  | 'conceptual'
  | 'visualization'
  | 'procedural'
  | 'programming'
  | 'recall'
  | 'application'

export interface CourseVideo {
  id: string              // unique concept/module key e.g. "bfs"
  title: string           // display title
  url: string             // video URL
  concept: string         // concept description for AI & AITE
  isFundamental?: boolean // true = inserted dynamically
  insertedAfter?: string  // which video id triggered this insertion
  simulatorUrl?: string   // path to simulator HTML file
  flashcardsUrl?: string  // path to flashcards HTML file
}

export interface QuizQuestion {
  id?: string
  conceptId?: string
  phase?: QuizPhase
  question: string
  options: string[]       // 4 MCQ options
  correctIndex: number    // 0-based index of correct option (server-only!)
  difficulty: 'easy' | 'medium' | 'hard'
  // AITE Phase 2 metadata: the cognitive difficulty category exercised by the item.
  difficultyType?: QuestionDifficultyType
  explanation?: string    // Explanation for the correct answer (server-only!)
}

// Question shape sent to the browser: never includes correctIndex or explanation.
export type PublicQuizQuestion = Omit<QuizQuestion, 'correctIndex' | 'explanation'>

export interface PhasedConceptQuizSet {
  pre: QuizQuestion[]     // Diagnostic baseline right after initial video
  post: QuizQuestion[]    // Unseen equivalent items after intervention
  delayed: QuizQuestion[] // Unseen retention check days later
}

export interface TaggedLearningResource {
  id: string
  conceptId: string
  modality: InterventionModality
  title: string
  description: string
  difficulty: 'easy' | 'medium' | 'hard'
  url?: string
}

export interface VideoQuizMap {
  [videoId: string]: QuizQuestion[]
}
