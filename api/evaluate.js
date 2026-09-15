// Gizmo Exam Reviewer - Gemini semantic answer judge for Vercel
// Server-only: keep GEMINI_API_KEY in Vercel Environment Variables.

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const REQUEST_TIMEOUT_MS = 2500;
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
  return `You are a fast semantic answer checker for a school reviewer. Decide whether the student's answer gives the same essential answer as the reference for the exact question.
Accept concise paraphrases, synonyms, abbreviations, equivalent math notation, and correct key steps. Reject reversed relationships, wrong variables/operations, or materially wrong/missing essential concepts. Do not require the reference wording. Use only the supplied text.
Subject: ${subject || ''}
Question: ${question}
Reference: ${referenceAnswer}
Student: ${studentAnswer}`;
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
          maxOutputTokens: 160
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
