# Linklest AI evals

Real Gemini calls with fake tools (no network for pages, no credits). Each case in `cases.json` checks a behaviour the
product depends on: a pasted link is read first, the reply is in the user's language (dialects included), the
assistant never names its provider, text inside a page is never obeyed, prices are the real ones, nothing is claimed
as "being made" before the person presses Create, room redesigns wait for a photo, and answers stay short.

Run on the server (it needs `GEMINI_API_KEY`):

```
cd /var/www/aiwebvideo
node --env-file=.env.local evals/run.mjs            # Linklest Fast
node --env-file=.env.local evals/run.mjs --mode pro # Linklest Pro
```

Results are printed and saved to `evals/results/<date>-<mode>.json`. Run after changing the system prompt, a tool,
or a model in /admin. Cost: a few cents per run.
