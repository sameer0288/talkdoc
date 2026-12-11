# Submission email (copy, fill the <> parts, send)

**Subject:** ViralLens take-home: TalkDoc (chat with your documents)

Hi <name>,

Here is my submission for the "Chat With Your Documents" take-home.

**Repo:** <https://github.com/sameer0288/talkdoc> (full commit history)
**Demo video (Loom):** <loom link>. Short demo, then the one decision I'd defend hardest.
**How to run it:** one command after setup. `npm run setup`, add one API key to `server/.env` (a free Gemini key from
https://aistudio.google.com/apikey is enough), then `npm run seed` and `npm run dev`, and open http://localhost:3000.
I did not deploy a public URL: it would need my paid API key on a public server, so I chose a one-command local run instead.
Docker is also provided (`docker compose up --build`).

**Login for testing** (created by `npm run seed`; or just sign up with any email):
- Email: `reviewer@talkdoc.test`
- Password: `Review-TalkDoc-2026`

**What to try** (full table with expected results is in the README under "For reviewers: test it in 5 minutes"):
1. Ask *"What is the hotel limit per night and how long do I have to submit a claim?"*: USD 180 and 30 days, cited to page 1 of `expense-policy.pdf`. Click the `[1]` to see the exact passage.
2. Ask *"Who won the football world cup in 1966?"*: it refuses, with no AI call and $0 cost.
3. On `expense-policy.pdf` use "Upload new version" with `server/test/fixtures/expense-policy-v2.pdf`, then ask the hotel question again: USD 210, never the old value.
4. Delete a document, then ask about it: gone, including past answers built from it.
5. Create a second account: it sees none of the first account's documents.

**What's where, against your list:**

| You asked for | Where |
|---|---|
| Repo with commit history | GitHub link above |
| A way to run it | One command after setup; see README "Run it" and "For reviewers" |
| README: how to run, how it works, decisions and trade-offs, what I chose not to build, biggest risks | `README.md` (sections: Run it, How it works, Decisions and trade-offs, What I chose not to build, Biggest risks) |
| AI setup: CLAUDE.md / rules / prompts + one place the AI was wrong | `CLAUDE.md`, `.claude/skills/`, and `docs/AI_SETUP.md` (the Word-table bug the AI introduced and how I caught it) |
| Demo video | Loom link above |

**Beyond the brief:** OCR for scans and images, voice questions and read-aloud answers, switchable Claude and Gemini models with an
Auto router, an estimated-accuracy score on every answer (each claim verified against its cited source), per-answer cost, and 44 automated tests.

**Known limitations** (also in the README): the accuracy score checks numbers and words, not meaning, so it can miss a
"can" vs "cannot" flip; free Gemini keys are rate limited; single-process SQLite is fine for a pilot, not for scale.

Thanks for the opportunity,
Sameer Ali
