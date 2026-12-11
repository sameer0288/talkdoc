# Architecture

```
Browser (Next.js, client components)
   │  same-origin /api/* (httpOnly session cookie)
   ▼
Next.js rewrite proxy ──► Express API (server/)
                              ├── auth.ts        scrypt passwords, session tokens (sha256 stored), rate limits
                              ├── documents.ts   multer upload → versioning → in-process ingestion queue (2 workers)
                              │      └── extract.ts → chunk.ts → embed.ts → SQLite (chunks + FTS5) → briefing
                              ├── chat.ts        rewrite → retrieve.ts → gate → cache → route → llm.ts (SSE) → grounding.ts
                              └── db.ts          node:sqlite, WAL, foreign keys, secure_delete
                    data/ talkdoc.db · uploads/<userId>/<uuid>.<ext> · cache/ (model weights)
```

## Data model
- `documents`: one row per logical document; `version` increments on re-upload; `status` processing → ready | failed.
- `chunks`: text, page/loc label, 384-d float32 embedding blob. `chunks_fts`: FTS5 mirror (doc name + text), BM25.
- `messages.sources`: JSON snapshot of the passages an answer used (with doc version) so citations survive later edits
  and stale answers can be flagged. Scrubbed when the source document is deleted.
- `answer_cache`: key = sha256(user, model, normalised question, retrieved chunk ids@version). Any document change purges the user's cache.

## Ingestion
1. Extract: PDF via pdfjs text items grouped into lines by y-position; gaps wider than 1.5× font size become ` | ` (table
   columns). < 40 chars/page ⇒ scanned ⇒ vision-model transcription with `=== Page N ===` markers. Images ⇒ Tesseract +
   vision model in parallel. DOCX ⇒ mammoth HTML ⇒ row-preserving text. Spreadsheets ⇒ SheetJS per-sheet ` | ` CSV.
2. Chunk: ≤1200 chars on line boundaries, 200-char overlap, never across pages.
3. Embed locally with `passage: <doc name> (<loc>)\n<text>`; the title prefix gives orphan chunks context.
4. One transaction writes chunks + FTS rows + status, only if the job still owns the current version.
5. Best-effort briefing (summary, key points, suggested questions) with the cheapest configured model.

## Answering
1. Follow-ups are rewritten to a standalone query by the cheapest model (only when there is history).
2. Hybrid retrieval over the user's ready docs (optionally a selected subset): cosine top-30 ∪ BM25 top-30 → RRF (k=60) → top 8.
3. Gate: no hits, or best cosine < 0.75 with no keyword hit ⇒ refuse without an LLM call.
4. Cache lookup (first turn only).
5. Route: explicit model, or Auto (fast tier for lookups; balanced/best for compare/summarise/calculate/≥3 docs/long questions).
6. Stream with `[n]` citations over SSE (`conversation`, `meta`, `delta`, `done`, `error` events).
7. Post-process: strip invalid citations, verify claims, score, persist, cache.

## Providers
`llm.ts` exposes `streamChat`, `complete`, `vision` over Anthropic (`@anthropic-ai/sdk`, adaptive thinking, effort by tier,
server-side refusal fallback on Opus/Sonnet 5.5) and Gemini (`@google/genai`). Adding a provider = one branch in each function + registry rows in `config.ts`.

## Scaling path
In-process queue → BullMQ/SQS workers; SQLite → Postgres + pgvector; local disk → S3 with per-user prefixes and
server-side encryption; brute-force vectors → ANN index. Interfaces (`retrieve`, `enqueue`, `deleteDocument`) stay the same.
