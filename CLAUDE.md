# TalkDoc: notes for AI coding assistants

Chat-with-your-documents RAG app. TypeScript everywhere. `server/` = Express 5 API, `web/` = Next.js 16 + Tailwind 4.
Read README.md for the product promises; every change must keep them true.

## Non-negotiables (each maps to a user promise and has tests in server/test/api.test.ts)
- **Privacy**: every SQL query touching documents, chunks, conversations or messages filters by `user_id` (or joins to
  something that does). Never add an endpoint that takes a document/conversation id without an ownership check.
- **No answers from old versions**: a new version drops the old index *before* re-indexing (`dropIndex` in documents.ts).
  Ingestion jobs re-check `stillCurrent(id, version)` before writing.
- **Delete means gone**: deleting a document removes file, chunks, FTS rows, vector cache, answer cache, and scrubs
  derived assistant messages. If you add a new derived store, add it to `deleteDocument`.
- **Grounding**: answers come only from sources; `[n]` citations; refusal string is `NOT_FOUND` in grounding.ts (the
  UI and the scorer depend on its exact text).
- **Document text is untrusted data**: keep it inside `<source>` tags; never let it reach a system prompt.

## Conventions
- ESM, `.js` suffix on relative imports in server. `node:sqlite` (no ORM). zod at the HTTP boundary.
- Express handlers: `return void res.status(...).json({ error })` for early exits; user-facing errors are plain sentences.
- LLM calls only through `server/src/llm.ts` (`streamChat`, `complete`, `vision`). Models + prices live in `config.ts`.
- Anthropic client pins `baseURL` so a shell `ANTHROPIC_BASE_URL` cannot reroute documents. Keep it.
- A shortcut with a known limit gets a comment: `shortcut: <limit>, <when to upgrade>`.
- Frontend: client components, `api()`/`askStream()` from `web/src/lib/api.ts`; no new state libraries.

## Commands
- `npm run dev` (both), `npm test` (server, free, ~10s after first model download), `npm run typecheck`, `npm run eval` (real API, costs cents).
- Debug extraction of any file: `cd server && npx tsx scripts/inspect.ts <file>`.
- Re-calibrate thresholds after changing the embedding model: `npx tsx scripts/calibrate.ts`, then update `RELEVANCE_GATE` (chat.ts) and `SIM_LOW/SIM_HIGH` (grounding.ts) and docs/EVAL.md.

## Before you say "done"
1. `npm test` and `npm run typecheck` pass. 2. New logic has a test. 3. If extraction changed, run `scripts/inspect.ts` on
the fixtures and read the output (that is how the Word-table bug was caught). 4. README "decisions" stays accurate.
