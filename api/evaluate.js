// Gizmo Exam Reviewer - Gemini semantic answer judge for Vercel
// Server-only: keep GEMINI_API_KEY in Vercel Environment Variables.

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const REQUEST_TIMEOUT_MS = 9000;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const evaluationSchema = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['correct', 'incorrect', 'uncertain'] },
    confidence: { type: 'number' },
    reason: { type: 'string' },
    matchedConcepts: { type: 'array', items: { type: 'string' } },
    missingOrWrongConcepts: { type: 'array', items: { type: 'string' } }
  },
  required: ['verdict', 'confidence', 'reason', 'matchedConcepts', 'missingOrWrongConcepts'],
  additionalProperties: false
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function buildPrompt({ question, referenceAnswer, studentAnswer, subject }) {
  return `You are the semantic answer judge for a school exam reviewer.

Your job is NOT to compare strings. Judge whether the student's answer communicates the same essential concept as the reference answer for the exact question.

Rules:
- Accept concise answers, paraphrases, synonyms, reordered wording, abbreviations, and simple grammatical differences when the meaning is correct.
- Do not require the student to copy the reference answer.
- Do not mark an answer wrong merely because it is shorter than the reference.
- For math, accept an equivalent form when it preserves the same mathematical meaning or operation.
- For procedures, accept a different wording if it performs the same required operation.
- Mark incorrect only when an essential concept, operation, relationship, condition, or value is wrong or materially missing.
- If the answer is plausibly correct but the available information is insufficient to decide, use uncertain.
- Do not invent facts outside the supplied question/reference/student answer.
- Be especially careful about negation and reversed relationships.
- Return only the requested JSON object.

Subject: ${subject || '(not specified)'}
Question: ${question}
Reference answer: ${referenceAnswer}
Student answer: ${studentAnswer}`;
}

async function callGemini({ question, referenceAnswer, studentAnswer, subject }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on Vercel.');
  }

  const url = `${GEMINI_API_BASE}/${encodeURIComponent(MODEL)}:generateContent`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: buildPrompt({ question, referenceAnswer, studentAnswer, subject }) }]
          }
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: evaluationSchema,
          maxOutputTokens: 300
        }
      })
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('Gemini request timed out after 9 seconds.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const providerMessage = data?.error?.message || `Gemini HTTP ${response.status}`;
    throw new Error(providerMessage);
  }

  const text = data?.candidates?.[0]?.content?.parts
    ?.map(part => part?.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini returned an empty evaluation.');
  }

  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error('Gemini returned invalid JSON.');
  }

  const verdict = String(result.verdict || '').toLowerCase();
  if (!['correct', 'incorrect', 'uncertain'].includes(verdict)) {
    throw new Error('Gemini returned an invalid verdict.');
  }

  return {
    verdict,
    confidence: clamp01(result.confidence),
    reason: String(result.reason || 'Gemini semantic comparison completed.'),
    matchedConcepts: Array.isArray(result.matchedConcepts) ? result.matchedConcepts.map(String) : [],
    missingOrWrongConcepts: Array.isArray(result.missingOrWrongConcepts)
      ? result.missingOrWrongConcepts.map(String)
      : [],
    provider: 'google-gemini',
    model: MODEL
  };
}

export default async function handler(req) {
  if (req.method === 'GET') {
    return json(200, {
      ok: true,
      service: 'gizmo-exam-reviewer-semantic-judge',
      provider: 'google-gemini',
      model: MODEL,
      configured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)
    });
  }

  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const question = String(body.question || '').trim();
    const referenceAnswer = String(body.referenceAnswer || '').trim();
    const studentAnswer = String(body.studentAnswer || '').trim();
    const subject = String(body.subject || '').trim();

    if (!question || !referenceAnswer || !studentAnswer) {
      return json(400, {
        error: 'question, referenceAnswer, and studentAnswer are required.'
      });
    }

    const result = await callGemini({
      question,
      referenceAnswer,
      studentAnswer,
      subject
    });

    return json(200, {
      ...result,
      correct: result.verdict === 'correct'
    });
  } catch (error) {
    return json(500, {
      error: 'Gemini semantic judge unavailable.',
      detail: error?.message || 'Unknown Gemini error.',
      provider: 'google-gemini',
      model: MODEL
    });
  }
}
