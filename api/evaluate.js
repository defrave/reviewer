// Gizmo Exam Reviewer - Gemini semantic answer judge for Vercel
// Server-only: keep GEMINI_API_KEY in Vercel Environment Variables.

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const REQUEST_TIMEOUT_MS = 1800;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const evaluationSchema = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      enum: ['correct', 'incorrect', 'uncertain']
    },
    confidence: {
      type: 'number'
    },
    reason: {
      type: 'string'
    },
    matchedConcepts: {
      type: 'array',
      items: { type: 'string' }
    },
    missingOrWrongConcepts: {
      type: 'array',
      items: { type: 'string' }
    }
  },
  required: [
    'verdict',
    'confidence',
    'reason',
    'matchedConcepts',
    'missingOrWrongConcepts'
  ],
  additionalProperties: false
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

function clamp01(value) {
  const n = Number(value);

  if (!Number.isFinite(n)) {
    return 0;
  }

  return Math.max(0, Math.min(1, n));
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()

    // Convert Unicode subscripts:
    // ₀₁₂₃₄₅₆₇₈₉ → 0123456789
    .replace(
      /[₀₁₂₃₄₅₆₇₈₉]/g,
      ch => '₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)
    )

    // Normalize multiplication symbols.
    .replace(/[×✕]/g, 'x')

    // Normalize division.
    .replace(/÷/g, '/')

    // Normalize dash characters.
    .replace(/[–—−]/g, '-')

    // Normalize whitespace.
    .replace(/\s+/g, ' ')
    .trim();
}

function hasAny(text, terms) {
  return terms.some(term => text.includes(term));
}

function quickJudge({
  question,
  referenceAnswer,
  studentAnswer,
  subject,
  concept
}) {
  const q = normalizeText(question);
  const a = normalizeText(referenceAnswer);
  const s = normalizeText(studentAnswer);

  if (!q || !a || !s) {
    return null;
  }

  // ------------------------------------------------------------
  // EXACT ANSWER MATCH
  // ------------------------------------------------------------

  if (
    s === a ||
    s.replace(/[^a-z0-9]+/g, '') ===
      a.replace(/[^a-z0-9]+/g, '')
  ) {
    return {
      verdict: 'correct',
      confidence: 1,
      reason: 'Exact answer match.',
      matchedConcepts: ['exact answer'],
      missingOrWrongConcepts: [],
      provider: 'local-fast'
    };
  }

  // ------------------------------------------------------------
  // MATRIX ELEMENT LOCATION
  // Example:
  // a₂₃ → row 2, column 3
  //
  // This also works with randomized questions.
  // ------------------------------------------------------------

  if (concept === 'finite_mathematics_31') {
    const normalizedQ = normalizeText(question);

    const m = normalizedQ.match(/a(\d)(\d)/i);

    if (m) {
      const row = m[1];
      const column = m[2];

      const student = normalizeText(studentAnswer);

      const hasCorrectRow = new RegExp(
        '\\brow\\s*' + row + '\\b'
      ).test(student);

      const hasCorrectColumn = new RegExp(
        '\\bcolumn\\s*' + column + '\\b'
      ).test(student);

      if (hasCorrectRow && hasCorrectColumn) {
        return {
          verdict: 'correct',
          confidence: 0.999,
          reason:
            `The matrix element a${row}${column} is in row ${row}, column ${column}.`,
          matchedConcepts: [
            `row ${row}`,
            `column ${column}`
          ],
          missingOrWrongConcepts: [],
          provider: 'local-fast'
        };
      }
    }
  }

  // ------------------------------------------------------------
  // MATRIX ORDER / PRODUCT ORDER
  // ------------------------------------------------------------

  if (
    concept === 'finite_mathematics_30' ||
    concept === 'finite_mathematics_36'
  ) {
    const cleanStudent = normalizeText(studentAnswer)
      .replace(/by/g, 'x');

    const compactStudent = cleanStudent.replace(/\s+/g, '');

    const dims = (
      normalizeText(question).match(/\d+/g) || []
    ).map(Number);

    // Matrix order.
    if (
      concept === 'finite_mathematics_30' &&
      dims.length >= 2
    ) {
      const wanted = `${dims[0]}x${dims[1]}`;

      if (compactStudent.includes(wanted)) {
        return {
          verdict: 'correct',
          confidence: 0.999,
          reason:
            `The matrix order is ${dims[0]} × ${dims[1]}.`,
          matchedConcepts: [wanted],
          missingOrWrongConcepts: [],
          provider: 'local-fast'
        };
      }
    }

    // Product order.
    if (
      concept === 'finite_mathematics_36' &&
      dims.length >= 3
    ) {
      const wanted = `${dims[0]}x${dims[2]}`;

      if (compactStudent.includes(wanted)) {
        return {
          verdict: 'correct',
          confidence: 0.999,
          reason:
            `The product order is ${dims[0]} × ${dims[2]}.`,
          matchedConcepts: [wanted],
          missingOrWrongConcepts: [],
          provider: 'local-fast'
        };
      }
    }
  }

  // ------------------------------------------------------------
  // X-INTERCEPT
  // y = 0
  // ------------------------------------------------------------

  if (
    concept === 'finite_mathematics_46' &&
    (
      /\by\s*=\s*0\b/.test(s) ||
      (
        /y/.test(s) &&
        /zero|0/.test(s) &&
        /set|make|replace|substitute/.test(s)
      )
    )
  ) {
    return {
      verdict: 'correct',
      confidence: 0.999,
      reason: 'Set y = 0 to find the x-intercept.',
      matchedConcepts: ['y = 0'],
      missingOrWrongConcepts: [],
      provider: 'local-fast'
    };
  }

  // ------------------------------------------------------------
  // Y-INTERCEPT
  // x = 0
  // ------------------------------------------------------------

  if (
    concept === 'finite_mathematics_47' &&
    (
      /\bx\s*=\s*0\b/.test(s) ||
      (
        /x/.test(s) &&
        /zero|0/.test(s) &&
        /set|make|replace|substitute/.test(s)
      )
    )
  ) {
    return {
      verdict: 'correct',
      confidence: 0.999,
      reason: 'Set x = 0 to find the y-intercept.',
      matchedConcepts: ['x = 0'],
      missingOrWrongConcepts: [],
      provider: 'local-fast'
    };
  }

  // ------------------------------------------------------------
  // FINITE MATHEMATICS
  // ------------------------------------------------------------

  // What does a₂₃ mean?
  if (/what does a.?23 mean/.test(q)) {
    const correct =
      /row\s*2/.test(s) &&
      /column\s*3/.test(s);

    const wrong =
      /row\s*3/.test(s) ||
      /column\s*2/.test(s);

    if (correct && !wrong) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason: 'a₂₃ means row 2, column 3.',
        matchedConcepts: [
          'row 2',
          'column 3'
        ],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Matrix order.
  if (/how is the order of a matrix/.test(q)) {
    const correct =
      hasAny(s, ['row', 'rows']) &&
      hasAny(s, ['column', 'columns']) &&
      !/column.*row/.test(s);

    if (correct) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'Matrix order is written as rows × columns.',
        matchedConcepts: [
          'rows',
          'columns'
        ],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Transpose.
  if (/what does transpose do/.test(q)) {
    const correct =
      hasAny(s, [
        'swap',
        'switch',
        'interchange',
        'exchange',
        'change'
      ]) &&
      hasAny(s, ['row', 'rows']) &&
      hasAny(s, ['column', 'columns']);

    if (correct) {
      return {
        verdict: 'correct',
        confidence: 0.995,
        reason:
          'A transpose swaps rows and columns.',
        matchedConcepts: [
          'rows become columns',
          'columns become rows'
        ],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Matrix addition/subtraction.
  if (
    /when can matrices be added or subtracted/.test(q)
  ) {
    if (
      hasAny(s, [
        'same order',
        'same dimensions',
        'same dimension',
        'same size'
      ])
    ) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'Matrices can be added or subtracted only when they have the same order.',
        matchedConcepts: ['same order'],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Matrix multiplication possible.
  if (
    /when is matrix multiplication possible/.test(q)
  ) {
    if (
      hasAny(s, ['columns']) &&
      hasAny(s, ['rows']) &&
      hasAny(s, ['equal', 'match', 'same'])
    ) {
      return {
        verdict: 'correct',
        confidence: 0.995,
        reason:
          'The first matrix columns must equal the second matrix rows.',
        matchedConcepts: [
          'inside dimensions match'
        ],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Product order.
  if (/product order/.test(q)) {
    if (
      /\bm\s*x\s*p\b/.test(s) ||
      /m\s*by\s*p/.test(s)
    ) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'For (m×n)(n×p), the product order is m×p.',
        matchedConcepts: ['m × p'],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Free variable.
  if (/what is a free variable/.test(q)) {
    if (
      hasAny(s, [
        'no pivot',
        'without a pivot',
        'non-pivot',
        'non pivot',
        'any value',
        'arbitrary value'
      ])
    ) {
      return {
        verdict: 'correct',
        confidence: 0.995,
        reason:
          'A free variable has no pivot and can take an arbitrary value.',
        matchedConcepts: ['no pivot'],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Feasible region.
  if (/what is the feasible region/.test(q)) {
    if (
      hasAny(s, [
        'points',
        'set',
        'region',
        'part',
        'area'
      ]) &&
      hasAny(s, [
        'satisfy constraints',
        'satisfying constraints',
        'meet the constraints',
        'constraints are satisfied',
        'all constraints'
      ])
    ) {
      return {
        verdict: 'correct',
        confidence: 0.995,
        reason:
          'The feasible region is the set of points satisfying all constraints.',
        matchedConcepts: [
          'feasible region',
          'constraints'
        ],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // X-intercept wording.
  if (/how do you find the x-intercept/.test(q)) {
    if (
      /\by\s*=\s*0\b/.test(s) ||
      (
        /y/.test(s) &&
        /zero|0/.test(s) &&
        /set|make|replace|substitute/.test(s)
      )
    ) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'Set y = 0 to find the x-intercept.',
        matchedConcepts: ['y = 0'],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // Y-intercept wording.
  if (/how do you find the y-intercept/.test(q)) {
    if (
      /\bx\s*=\s*0\b/.test(s) ||
      (
        /x/.test(s) &&
        /zero|0/.test(s) &&
        /set|make|replace|substitute/.test(s)
      )
    ) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'Set x = 0 to find the y-intercept.',
        matchedConcepts: ['x = 0'],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // ------------------------------------------------------------
  // GENERAL SCIENCE
  // ------------------------------------------------------------

  // Pressure formula.
  if (/formula for pressure/.test(q)) {
    if (
      /p\s*=\s*f\s*\/\s*a/.test(s) ||
      (
        /pressure.*force.*area/.test(s) &&
        /force\s*\/\s*area/.test(s)
      )
    ) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'Pressure equals force divided by area.',
        matchedConcepts: ['P = F/A'],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  // SI unit of pressure.
  if (
    /si unit of pressure/.test(q) &&
    hasAny(s, [
      'pascal',
      'pascals',
      'pa'
    ])
  ) {
    return {
      verdict: 'correct',
      confidence: 0.999,
      reason:
        'The SI unit of pressure is the pascal (Pa).',
      matchedConcepts: ['pascal'],
      missingOrWrongConcepts: [],
      provider: 'local-fast'
    };
  }

  // Bernoulli.
  if (
    /bernoulli.*fluid moves faster/.test(q) &&
    hasAny(s, [
      'decrease',
      'decreases',
      'lower',
      'less'
    ]) &&
    hasAny(s, ['pressure'])
  ) {
    return {
      verdict: 'correct',
      confidence: 0.995,
      reason:
        'Faster-moving fluid corresponds to lower pressure.',
      matchedConcepts: ['lower pressure'],
      missingOrWrongConcepts: [],
      provider: 'local-fast'
    };
  }

  // ------------------------------------------------------------
  // THEOLOGY
  // ------------------------------------------------------------

  // Gospel.
  if (
    /high point of the liturgy of the word/.test(q) &&
    /gospel/.test(s)
  ) {
    return {
      verdict: 'correct',
      confidence: 0.999,
      reason:
        'The Gospel is the high point of the Liturgy of the Word.',
      matchedConcepts: ['Gospel'],
      missingOrWrongConcepts: [],
      provider: 'local-fast'
    };
  }

  // Rosary categories.
  if (/four categories of the rosary mysteries/.test(q)) {
    const categories = [
      'joyful',
      'luminous',
      'sorrowful',
      'glorious'
    ];

    const ok = categories.every(
      category => s.includes(category)
    );

    if (ok) {
      return {
        verdict: 'correct',
        confidence: 0.999,
        reason:
          'The four categories are Joyful, Luminous, Sorrowful, and Glorious.',
        matchedConcepts: [
          'four Rosary categories'
        ],
        missingOrWrongConcepts: [],
        provider: 'local-fast'
      };
    }
  }

  return null;
}

// ------------------------------------------------------------
// GEMINI PROMPT
// ------------------------------------------------------------

function buildPrompt({
  question,
  referenceAnswer,
  studentAnswer,
  subject,
  concept
}) {
  return `You are the semantic judge for a school exam reviewer.

Judge ONLY whether the student's answer correctly answers the exact question and conveys the same essential meaning as the reference answer.

Rules:

- Accept concise paraphrases.
- Accept synonyms.
- Accept abbreviations.
- Accept equivalent mathematical notation.
- Accept reordered wording.
- Accept correct key steps.
- Do NOT require the student's wording to resemble the reference.
- Accept correct meaning even when grammar is imperfect.
- Reject reversed relationships.
- Reject wrong variables.
- Reject wrong operations.
- Reject wrong values.
- Reject answers missing an essential concept.
- For procedures, accept a correct equivalent step.
- Example: "make x zero" = "set x = 0".
- For definitions, accept a shorter definition if it contains the essential concept.
- Ignore capitalization.
- Ignore minor punctuation.
- Ignore minor spelling errors.
- The concept ID is an internal label.
- Use the concept ID to understand the intended concept even when the question wording is randomized.
- For generated numeric math questions, calculate the expected answer from the numbers in the question.
- Equivalent notation such as "3 by 4" and "3 × 4" is correct.
- Do not mark an answer incorrect simply because it uses different wording.
- Do not invent requirements that are not present in the reference answer.
- If the answer clearly conveys the correct concept, choose correct.
- If it clearly gives the wrong concept/value/relationship, choose incorrect.
- Use uncertain only when the answer genuinely cannot be determined.

Examples:

Q:
What does a₂₃ mean?

Reference:
Row 2, column 3.

Student:
row 2 and column 3 of matrix a

Verdict:
correct

Q:
How do you find the y-intercept?

Reference:
Set x = 0 and solve for y.

Student:
make x = 0

Verdict:
correct

Q:
What is a free variable?

Reference:
A variable without a pivot.

Student:
a variable that can take any value

Verdict:
correct

Q:
How do you find the x-intercept?

Reference:
Set y = 0 and solve for x.

Student:
set x = 0

Verdict:
incorrect

Now judge this answer:

Concept ID:
${concept || ''}

Subject:
${subject || ''}

Question:
${question}

Reference answer:
${referenceAnswer}

Student answer:
${studentAnswer}`;
}

// ------------------------------------------------------------
// GEMINI API CALL
// ------------------------------------------------------------

async function callGemini({
  question,
  referenceAnswer,
  studentAnswer,
  subject,
  concept
}) {
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY;

  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on Vercel.'
    );
  }

  const url =
    `${GEMINI_API_BASE}/${encodeURIComponent(MODEL)}:generateContent`;

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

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
            parts: [
              {
                text: buildPrompt({
                  question,
                  referenceAnswer,
                  studentAnswer,
                  subject,
                  concept
                })
              }
            ]
          }
        ],

        generationConfig: {
          temperature: 0.1,

          thinkingConfig: {
            thinkingLevel: 'minimal'
          },

          responseMimeType: 'application/json',

          responseSchema: evaluationSchema,

          maxOutputTokens: 160
        }
      })
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error(
        'Gemini request timed out after 1.8 seconds.'
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const data =
    await response.json().catch(() => ({}));

  if (!response.ok) {
    const providerMessage =
      data?.error?.message ||
      `Gemini HTTP ${response.status}`;

    throw new Error(providerMessage);
  }

  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map(part => part?.text || '')
      .join('')
      .trim();

  if (!text) {
    throw new Error(
      'Gemini returned an empty evaluation.'
    );
  }

  let result;

  try {
    result = JSON.parse(text);
  } catch {
    throw new Error(
      'Gemini returned invalid JSON.'
    );
  }

  const verdict =
    String(result.verdict || '').toLowerCase();

  if (
    ![
      'correct',
      'incorrect',
      'uncertain'
    ].includes(verdict)
  ) {
    throw new Error(
      'Gemini returned an invalid verdict.'
    );
  }

  return {
    verdict,

    confidence: clamp01(
      result.confidence
    ),

    reason:
      String(
        result.reason ||
        'Gemini semantic comparison completed.'
      ),

    matchedConcepts:
      Array.isArray(result.matchedConcepts)
        ? result.matchedConcepts.map(String)
        : [],

    missingOrWrongConcepts:
      Array.isArray(result.missingOrWrongConcepts)
        ? result.missingOrWrongConcepts.map(String)
        : [],

    provider: 'google-gemini',

    model: MODEL
  };
}

// ------------------------------------------------------------
// VERCEL SERVERLESS HANDLER
// ------------------------------------------------------------

export default async function handler(req) {

  // Health check.
  if (req.method === 'GET') {
    return json(200, {
      ok: true,
      service:
        'gizmo-exam-reviewer-semantic-judge',

      provider:
        'google-gemini',

      model:
        MODEL,

      configured:
        Boolean(
          process.env.GEMINI_API_KEY ||
          process.env.GOOGLE_API_KEY
        )
    });
  }

  // Only POST is allowed for evaluations.
  if (req.method !== 'POST') {
    return json(405, {
      error: 'Method not allowed.'
    });
  }

  try {
    const body =
      typeof req.body === 'string'
        ? JSON.parse(req.body)
        : (req.body || {});

    const question =
      String(body.question || '').trim();

    const referenceAnswer =
      String(body.referenceAnswer || '').trim();

    const studentAnswer =
      String(body.studentAnswer || '').trim();

    const subject =
      String(body.subject || '').trim();

    const concept =
      String(body.concept || '').trim();

    if (
      !question ||
      !referenceAnswer ||
      !studentAnswer
    ) {
      return json(400, {
        error:
          'question, referenceAnswer, and studentAnswer are required.'
      });
    }

    // --------------------------------------------------------
    // FIRST: deterministic/local semantic checking.
    //
    // This is intentionally done BEFORE Gemini.
    // Common answers should be nearly instant.
    // --------------------------------------------------------

    const fast = quickJudge({
      question,
      referenceAnswer,
      studentAnswer,
      subject,
      concept
    });

    if (fast) {
      return json(200, {
        ...fast,

        model: MODEL,

        correct:
          fast.verdict === 'correct'
      });
    }

    // --------------------------------------------------------
    // SECOND: Gemini semantic judge.
    //
    // Only genuinely ambiguous answers reach this point.
    // --------------------------------------------------------

    const result =
      await callGemini({
        question,
        referenceAnswer,
        studentAnswer,
        subject,
        concept
      });

    return json(200, {
      ...result,

      correct:
        result.verdict === 'correct'
    });

  } catch (error) {

    return json(500, {
      error:
        'Gemini semantic judge unavailable.',

      detail:
        error?.message ||
        'Unknown Gemini error.',

      provider:
        'google-gemini',

      model:
        MODEL
    });
  }
}
