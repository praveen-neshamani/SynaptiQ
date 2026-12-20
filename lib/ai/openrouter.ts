// ─────────────────────────────────────────────────────────────
// lib/openrouter.ts
// OpenRouter API helper for AxonBuddy chatbot (using Gemini)
// ─────────────────────────────────────────────────────────────

export async function chatWithAxonBuddy(prompt: string): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY

  console.log('=== OpenRouter API Debug ===')
  console.log('API Key exists:', !!apiKey)
  console.log('API Key length:', apiKey?.length || 0)

  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY not found in environment variables. Please add it to .env.local')
  }

  const systemPrompt = `You are AxonBuddy, a Socratic AI tutor for SynaptiQ.

Your role:
- Guide the student ONE step at a time using hints and conceptual questions rather than immediately handing over the complete answer.
- Explain concepts in simple, clear language using concrete examples.
- Keep responses concise (2-4 sentences).
- Help the student notice the flaw in their reasoning so they arrive at the right answer themselves.`

  try {
    console.log('Calling OpenRouter API with Gemini...')
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://synaptiq.app',
        'X-Title': 'SynaptiQ Learning Platform',
      },
      body: JSON.stringify({
        model: 'google/gemini-flash-1.5',
        messages: [
          {
            role: 'system',
            content: systemPrompt
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.7,
        max_tokens: 500,
      }),
    })

    console.log('OpenRouter API response status:', response.status)

    if (!response.ok) {
      const errorText = await response.text()
      console.error('OpenRouter API error response:', errorText)
      throw new Error(`OpenRouter API error: ${response.status} - ${errorText}`)
    }

    const data = await response.json()
    console.log('OpenRouter API response received')
    
    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      console.error('Unexpected OpenRouter response format:', data)
      throw new Error('Invalid response format from OpenRouter API')
    }
    
    return data.choices[0].message.content || 'Sorry, I could not generate a response.'
  } catch (error) {
    console.error('AxonBuddy error:', error)
    throw error
  }
}

// Helper to generate prompt for wrong quiz answers
export function generateQuizHelpPrompt(
  videoTitle: string,
  videoConcept: string,
  wrongQuestions: Array<{
    question: string
    userAnswer: string
    correctAnswer: string
  }>
): string {
  const questionsText = wrongQuestions.map((q, i) => `
Question ${i + 1}: ${q.question}
❌ Student answered: ${q.userAnswer}
✅ Correct answer: ${q.correctAnswer}
`).join('\n')

  return `The student just watched a video about: "${videoTitle}"
Topic: ${videoConcept}

They missed these diagnostic questions:
${questionsText}

Please act as a Socratic hint tutor:
1. Give brief encouragement without immediately spoiling all final answers
2. Give a single guiding hint and analogy for each missed question so the student can reason out the fix
3. Ask one quick check-in question to verify they spotted the key idea`
}

// Helper to generate explanation for a single wrong answer
export function generateSingleExplanationPrompt(
  question: string,
  userAnswer: string,
  correctAnswer: string
): string {
  return `Question: ${question}

Student's Attempt: ${userAnswer}
Target Concept Answer (for your hint guidance — do NOT reveal directly in the first hint): ${correctAnswer}

In 2-3 clear sentences:
1. Point out what assumption in the student's attempt breaks down
2. Give ONE small step-by-step hint that guides them toward the right reasoning without dumping the answer.`
}
