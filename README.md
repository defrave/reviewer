# Gizmo Exam Reviewer — Grok 4.6 (Vercel)

This version is designed for GitHub + Vercel. The browser hosts the reviewer and sends semantic grading requests to `/api/evaluate`. The Vercel function keeps `XAI_API_KEY` server-side and calls xAI's Responses API with `grok-4.6`.

## GitHub layout

```text
/
├── index.html
├── api/
│   └── evaluate.js
├── vercel.json
├── .gitignore
└── README.md
```

## Vercel

1. Set the project's **Root Directory** to `/` (repository root).
2. Add environment variable `XAI_API_KEY` under Production (Preview optional).
3. Redeploy after changing environment variables or source files.

## Health check

After deployment, open `/api/evaluate` on your Vercel domain. It should return JSON with `ok: true`, `model: "grok-4.6"`, and whether the API key is configured.

Do not put the xAI API key in `index.html` or GitHub.
