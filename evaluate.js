export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'gizmo-grok-evaluator',
      model: 'grok-4.6',
      apiKeyConfigured: Boolean(process.env.XAI_API_KEY)
    });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const key = process.env.XAI_API_KEY;
  if (!key) {
    return res.status(500).json({
      error: 'XAI_API_KEY is not configured in Vercel.',
      code: 'MISSING_XAI_API_KEY'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'Missing grading prompt.', code: 'MISSING_PROMPT' });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55000);

    const response = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'grok-4.6',
        reasoning: { effort: 'high' },
        store: false,
        input: [
          {
            role: 'system',
            content: 'You are the semantic grading engine for Gizmo Exam Reviewer. Reason carefully about the question, reference answer, subject, and student answer. Judge meaning and correctness, not word overlap. Return only the requested structured result.'
          },
          { role: 'user', content: prompt }
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'gizmo_answer_evaluation',
            strict: true,
            schema: {
              type: 'object',
              properties: {
                verdict: { type: 'string', enum: ['correct', 'incorrect', 'uncertain'] },
                confidence: { type: 'number', minimum: 0, maximum: 1 },
                reason: { type: 'string' },
                matchedConcepts: { type: 'array', items: { type: 'string' } },
                missingOrWrongConcepts: { type: 'array', items: { type: 'string' } }
              },
              required: ['verdict', 'confidence', 'reason', 'matchedConcepts', 'missingOrWrongConcepts'],
              additionalProperties: false
            }
          }
        }
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    const rawText = await response.text();
    if (!response.ok) {
      let detail = rawText.slice(0, 1500);
      try {
        const j = JSON.parse(rawText);
        detail = j?.error?.message || j?.error || rawText.slice(0, 1500);
      } catch (_) {}
      console.error('xAI request failed:', response.status, detail);
      return res.status(502).json({
        error: `xAI API request failed (${response.status}).`,
        code: 'XAI_API_ERROR',
        detail: String(detail)
      });
    }

    let data;
    try { data = JSON.parse(rawText); }
    catch (_) { return res.status(502).json({ error: 'xAI returned invalid JSON.', code: 'XAI_INVALID_JSON' }); }

    const text = data.output_text || extractOutputText(data.output) || '';
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (_) {}
    if (!parsed) {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) { try { parsed = JSON.parse(match[0]); } catch (_) {} }
    }
    if (!parsed) {
      console.error('Could not parse structured xAI output:', text.slice(0, 2000));
      return res.status(502).json({ error: 'Grok returned no usable grading result.', code: 'XAI_NO_GRADING_RESULT' });
    }

    return res.status(200).json({
      verdict: String(parsed.verdict || 'uncertain').toLowerCase(),
      confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0)),
      reason: String(parsed.reason || ''),
      matchedConcepts: Array.isArray(parsed.matchedConcepts) ? parsed.matchedConcepts : [],
      missingOrWrongConcepts: Array.isArray(parsed.missingOrWrongConcepts) ? parsed.missingOrWrongConcepts : [],
      source: 'grok-4.6'
    });
  } catch (err) {
    console.error('Evaluator error:', err);
    const isAbort = err?.name === 'AbortError';
    return res.status(504).json({
      error: isAbort ? 'Grok evaluation timed out.' : (err?.message || 'Server error.'),
      code: isAbort ? 'XAI_TIMEOUT' : 'EVALUATOR_ERROR'
    });
  }
}

function extractOutputText(output) {
  if (typeof output === 'string') return output;
  if (!Array.isArray(output)) return '';
  return output
    .flatMap(item => Array.isArray(item?.content) ? item.content : [])
    .map(c => c?.text || '')
    .filter(Boolean)
    .join('');
}
