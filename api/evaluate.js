// api/evaluate.js
// Gizmo Exam Reviewer — Grok 4.6 semantic answer judge
//
// Required Vercel environment variable:
//   XAI_API_KEY
//
// Frontend endpoint:
//   POST /api/evaluate
//
// Health check:
//   GET /api/evaluate

export default async function handler(req, res) {
  // ------------------------------------------------------------
  // Basic response headers
  // ------------------------------------------------------------
  res.setHeader("Cache-Control", "no-store");

  // ------------------------------------------------------------
  // Health check
  // ------------------------------------------------------------
  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "gizmo-grok-evaluator",
      model: "grok-4.6",
      apiKeyConfigured: Boolean(process.env.XAI_API_KEY)
    });
  }

  // ------------------------------------------------------------
  // Only POST is allowed for evaluation
  // ------------------------------------------------------------
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");

    return res.status(405).json({
      ok: false,
      error: "Method not allowed."
    });
  }

  // ------------------------------------------------------------
  // API key
  // ------------------------------------------------------------
  const apiKey = process.env.XAI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      ok: false,
      error: "XAI_API_KEY is not configured in Vercel environment variables."
    });
  }

  // ------------------------------------------------------------
  // Read request body safely
  // ------------------------------------------------------------
  let body = req.body;

  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({
        ok: false,
        error: "Request body is not valid JSON."
      });
    }
  }

  body = body || {};

  const question = String(body.question || "").trim();
  const referenceAnswer = String(
    body.referenceAnswer ||
    body.expected ||
    body.answer ||
    ""
  ).trim();

  const studentAnswer = String(
    body.studentAnswer ||
    body.userInput ||
    body.answerGiven ||
    ""
  ).trim();

  const subject = String(
    body.subject ||
    "General"
  ).trim();

  // The frontend may already send a complete prompt.
  // If it does not, we construct one here.
  const suppliedPrompt = String(body.prompt || "").trim();

  if (!question) {
    return res.status(400).json({
      ok: false,
      error: "Missing question."
    });
  }

  if (!referenceAnswer) {
    return res.status(400).json({
      ok: false,
      error: "Missing reference answer."
    });
  }

  if (!studentAnswer) {
    return res.status(400).json({
      ok: false,
      error: "Missing student answer."
    });
  }

  // ------------------------------------------------------------
  // Prompt for Grok
  // ------------------------------------------------------------
  const evaluationPrompt = suppliedPrompt || `
You are the semantic answer judge for Gizmo Exam Reviewer.

Your job is to determine whether a student's answer demonstrates
the same essential concept as the reference answer.

IMPORTANT:
- Do NOT require exact wording.
- Do NOT require the student to reproduce the reference answer word-for-word.
- Accept valid paraphrases.
- Accept concise answers when they contain the essential concept.
- Accept equivalent mathematical notation.
- Accept common abbreviations when their meaning is clear.
- Ignore capitalization, punctuation, and harmless grammar differences.
- Do not mark an answer wrong merely because it is shorter than the reference.
- Judge the meaning, not the wording.

However:
- Do NOT accept an answer that merely mentions a related topic.
- Do NOT invent missing concepts for the student.
- If the student gives only part of a multi-part required procedure,
  determine whether that missing part is essential.
- If the student's answer contradicts the reference answer, mark it incorrect.
- If the answer is genuinely ambiguous and cannot reliably be classified,
  mark it uncertain.

Question:
${question}

Reference answer:
${referenceAnswer}

Student answer:
${studentAnswer}

Subject:
${subject}

Return a semantic judgment according to these rules:

CORRECT:
The student's answer expresses the essential idea required by the
reference answer, even if phrased differently.

INCORRECT:
The student's answer is wrong, contradictory, substantially incomplete,
or answers a different concept.

UNCERTAIN:
There is not enough information to confidently classify the answer.

Pay special attention to:
1. Conceptual equivalence
2. Mathematical equivalence
3. Valid paraphrases
4. Required steps or conditions
5. Contradictions
6. Whether the student actually answered the question asked
`;

  // ------------------------------------------------------------
  // Structured output schema
  //
  // IMPORTANT:
  // For the xAI Responses API, structured output is placed under:
  //
  //   text.format
  //
  // NOT:
  //
  //   response_format
  // ------------------------------------------------------------
  const evaluationSchema = {
    type: "object",

    properties: {
      verdict: {
        type: "string",
        enum: [
          "correct",
          "incorrect",
          "uncertain"
        ]
      },

      confidence: {
        type: "number",
        minimum: 0,
        maximum: 1
      },

      reason: {
        type: "string"
      },

      matchedConcepts: {
        type: "array",
        items: {
          type: "string"
        }
      },

      missingOrWrongConcepts: {
        type: "array",
        items: {
          type: "string"
        }
      }
    },

    required: [
      "verdict",
      "confidence",
      "reason",
      "matchedConcepts",
      "missingOrWrongConcepts"
    ],

    additionalProperties: false
  };

  // ------------------------------------------------------------
  // Call xAI Responses API
  // ------------------------------------------------------------
  let xaiResponse;

  try {
    xaiResponse = await fetch(
      "https://api.x.ai/v1/responses",
      {
        method: "POST",

        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },

        body: JSON.stringify({
          model: "grok-4.6",

          reasoning: {
            effort: "high"
          },

          store: false,

          input: [
            {
              role: "system",
              content:
                "You are a strict but fair semantic answer judge for an educational exam reviewer. Judge meaning rather than exact wording."
            },
            {
              role: "user",
              content: evaluationPrompt
            }
          ],

          // ------------------------------------------------------
          // CURRENT xAI Responses API structured-output format
          // ------------------------------------------------------
          text: {
            format: {
              type: "json_schema",
              name: "gizmo_answer_evaluation",
              schema: evaluationSchema,
              strict: true
            }
          }
        })
      }
    );
  } catch (error) {
    return res.status(502).json({
      ok: false,
      error: "Could not connect to xAI.",
      details: error?.message || String(error)
    });
  }

  // ------------------------------------------------------------
  // Read xAI response
  // ------------------------------------------------------------
  let xaiData;

  try {
    xaiData = await xaiResponse.json();
  } catch {
    return res.status(502).json({
      ok: false,
      error: "xAI returned an unreadable response.",
      status: xaiResponse.status
    });
  }

  // ------------------------------------------------------------
  // xAI error
  // ------------------------------------------------------------
  if (!xaiResponse.ok) {
    const xaiError =
      xaiData?.error?.message ||
      xaiData?.error ||
      xaiData?.message ||
      "Unknown xAI API error.";

    return res.status(xaiResponse.status || 502).json({
      ok: false,
      error: xaiError,
      provider: "xAI",
      model: "grok-4.6"
    });
  }

  // ------------------------------------------------------------
  // Extract structured JSON from Responses API
  //
  // Current Responses API structure:
  //
  // output[]
  //   -> type: "message"
  //      -> content[]
  //         -> type: "output_text"
  //            -> text: "{...JSON...}"
  // ------------------------------------------------------------
  let outputText = null;

  if (Array.isArray(xaiData?.output)) {
    for (const item of xaiData.output) {
      if (item?.type !== "message") continue;

      if (!Array.isArray(item.content)) continue;

      for (const content of item.content) {
        if (
          content?.type === "output_text" &&
          typeof content?.text === "string"
        ) {
          outputText = content.text;
          break;
        }
      }

      if (outputText) break;
    }
  }

  // Some SDK/API variants may expose output_text differently.
  if (!outputText && typeof xaiData?.output_text === "string") {
    outputText = xaiData.output_text;
  }

  if (!outputText) {
    return res.status(502).json({
      ok: false,
      error: "Grok returned no usable evaluation output.",
      provider: "xAI",
      model: "grok-4.6",
      rawStatus: xaiData?.status || null
    });
  }

  // ------------------------------------------------------------
  // Parse structured JSON
  // ------------------------------------------------------------
  let evaluation;

  try {
    evaluation = JSON.parse(outputText);
  } catch (error) {
    return res.status(502).json({
      ok: false,
      error: "Grok returned output that could not be parsed as JSON.",
      details: error?.message || String(error)
    });
  }

  // ------------------------------------------------------------
  // Normalize and validate the result
  // ------------------------------------------------------------
  const allowedVerdicts = new Set([
    "correct",
    "incorrect",
    "uncertain"
  ]);

  let verdict = String(
    evaluation?.verdict || "uncertain"
  ).toLowerCase();

  if (!allowedVerdicts.has(verdict)) {
    verdict = "uncertain";
  }

  let confidence = Number(evaluation?.confidence);

  if (!Number.isFinite(confidence)) {
    confidence = 0.5;
  }

  confidence = Math.max(
    0,
    Math.min(1, confidence)
  );

  const reason = String(
    evaluation?.reason || ""
  ).trim();

  const matchedConcepts = Array.isArray(
    evaluation?.matchedConcepts
  )
    ? evaluation.matchedConcepts.map(String)
    : [];

  const missingOrWrongConcepts = Array.isArray(
    evaluation?.missingOrWrongConcepts
  )
    ? evaluation.missingOrWrongConcepts.map(String)
    : [];

  // ------------------------------------------------------------
  // Return result to Gizmo Exam Reviewer
  // ------------------------------------------------------------
  return res.status(200).json({
    ok: true,

    provider: "xAI",
    model: "grok-4.6",

    verdict,
    confidence,
    reason,

    matchedConcepts,
    missingOrWrongConcepts,

    question,
    referenceAnswer,
    studentAnswer
  });
}
