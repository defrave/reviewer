# Gizmo Exam Reviewer — Free Gemini AI Judge

This package keeps the self-contained Gizmo Exam Reviewer frontend and adds a Vercel serverless semantic-answer judge powered by the Gemini API.

## Architecture

Browser → `/api/evaluate` → Gemini API → semantic verdict

If the API is unavailable, the existing local semantic checker remains the fallback.

## Recommended free model

The backend defaults to `gemini-3.5-flash-lite`. You can change the model in Vercel with `GEMINI_MODEL` if desired.

## Setup

1. Upload the contents of this folder to the ROOT of your GitHub repository `defrave/reviewer-web`.
2. Make sure the repository root contains:

   - `index.html`
   - `api/evaluate.js`
   - `vercel.json`
   - `package.json`
   - `.gitignore`
   - `README.md`

3. In Google AI Studio, create a Gemini API key. Do NOT put the key in GitHub or inside `index.html`.
4. In Vercel, open the project → Settings → Environment Variables.
5. Add:

   `GEMINI_API_KEY = your-new-gemini-key`

   Apply it to Production (and Preview if you want preview deployments to use AI).
6. Redeploy the Vercel project after saving the environment variable.
7. Open `/api/evaluate` on the Vercel domain. It should return a JSON health response showing `provider: google-gemini` and `configured: true`.
8. Test the reviewer.

## Test case

Question: What does transpose do?

Student answer: swap row and column

Reference answer: It changes rows into columns and columns into rows.

The semantic judge should mark this correct.

## Security

Never commit the Gemini API key. It belongs only in Vercel Environment Variables. Google recommends environment variables for API keys.

## Notes

- The frontend is self-contained and does not need the original PPTX/PDF/DOCX files at runtime.
- The local semantic checker still works if Gemini is unavailable.
- The AI judge is only called when the local checker cannot confidently establish correctness, which conserves free-tier requests.
