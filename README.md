# TalkDoc: chat with your documents, with receipts

Upload contracts, policies, manuals, reports, scans and photos. Ask in plain language. Every answer cites the exact passage
it came from, is **checked against that passage before you see it**, and carries an estimated-accuracy score. When the
documents don't contain the answer, TalkDoc says so instead of guessing.

Built from scratch for the ViralLens take-home: TypeScript throughout, Next.js + Tailwind frontend, Express backend, RAG.

---

## Run it

**Requirements:** Node 22.5+ (uses the built-in `node:sqlite`) and at least one API key: Anthropic and/or Google Gemini.

```bash
npm run setup                         # installs root, server and web
cp server/.env.example server/.env    # then add ANTHROPIC_API_KEY and/or GEMINI_API_KEY
npm run dev                           # API on :4000, web on http://localhost:3000
```

Or with Docker: `docker compose up --build` → http://localhost:3000 (data persists in a named volume).

First run downloads two local models into `server/data/cache` (≈120 MB embeddings, ≈10 MB OCR language data). This happens
once.

| Command | What it does |
|---|---|
| `npm run dev` | API + web with hot reload |
| `npm test` | 43 tests: unit and end-to-end API (real parsing, real embeddings, mocked LLM, free) |
| `npm run eval` | Accuracy eval against **real** models (costs cents), every configured model + the Auto router |
| `npm run typecheck` | Server, scripts, tests and web |

---

## What users told us → what we built

| What users said | What TalkDoc does |
|---|---|
| "A wrong answer is worse than no answer, and I need to see where each answer came from." | Answers only from retrieved passages, with `[n]` citations on every sentence. Click a citation to see the exact passage, highlighted, and open the original at that page. Every claim is verified locally against its cited source (all numbers must appear verbatim). Off-topic questions are refused **before** any AI call. |
| "My documents are private." | Every query is scoped by `user_id` at the SQL layer; files are served only to their owner; httpOnly session cookies; local embeddings and OCR, so document text is only sent to the AI provider for answering, summarising and reading images/scans. Tested: a second user cannot list, read, delete, retry, or chat over another user's data. |
| "I often upload a newer version. I can't have answers coming from the old one." | Uploading a file with the same name creates **v2**: the old index is deleted *before* the new one is built, so there is no window where v1 can answer. Old answers keep their version and are flagged "based on an older version". Identical re-uploads are a no-op. |
| "My files are long PDFs full of tables, not neat text." | PDF text is rebuilt from glyph positions, so table columns become `cell \| cell \| cell` rows; Word and HTML tables are kept row-by-row; spreadsheets become per-sheet tables. Chunks never split a row and never cross a page, so a citation is always one page. Hybrid search (BM25 + vectors) finds exact figures and clause numbers that embeddings alone miss. Scanned PDFs are detected and OCR'd. |
| "Half my documents were written by other people. I don't always know what's in them." | Each document gets a briefing on upload: what it is, up to 5 must-not-miss points (dates, amounts, obligations, penalties), and 3 questions it can answer, one click to ask. Document text is treated as untrusted data: instructions inside documents are ignored (prompt-injection fixture included in tests). |
| "When I delete something, I expect it to be gone." | Delete removes the file, every chunk, the full-text index, the vector cache, cached answers, and **past answers derived from it**. SQLite runs with `secure_delete=ON` so freed pages are zeroed on disk. Verified in tests. |

## Beyond the brief

- **Model orchestra: Claude and Gemini, switchable per question.** Pick Claude Haiku / Sonnet / Opus 5.5 or Gemini Flash / Pro, or leave it on **Auto**, which routes simple lookups to the cheapest model and comparisons, summaries, calculations or multi-document questions to a stronger one. The reason is shown on each answer.
- **Estimated accuracy on every answer**: `70% × share of claims verified against their cited sources + 30% × retrieval strength`. Click the badge to see the breakdown and the exact statements to double-check. Computed locally, no extra AI cost.
- **Cost engineering**: local embeddings and OCR ($0 indexing), no-LLM refusal for off-topic questions, an answer cache keyed on *document versions* (so it can never serve a stale answer), cheapest-model routing, per-answer cost and latency, and a running spend meter.
- **OCR and image understanding**: images go through Tesseract (exact characters, free) and a vision model (charts, handwriting, layout) in parallel; scanned PDFs are transcribed page by page by a vision model.
- **Voice**: dictate questions; read any answer aloud; **hands-free voice mode** (ask → hear the answer → mic re-opens). Browser-native Web Speech API, so no audio leaves the browser for transcription.
- **Scope**: tick documents to ask only those. **Follow-ups** ("and the second one?") are rewritten into standalone search queries.
- **Responsive**: three columns on desktop, drawers on tablet and phone.

Supported: PDF (text and scanned), DOCX, XLSX/XLS/ODS, CSV/TSV, TXT, MD, JSON, HTML, XML, RTF, PNG, JPG, WEBP, GIF, BMP, TIFF. Up to 50 MB and 20 files per upload.

---

## How it works

```
upload ─► extract (pdfjs layout / mammoth / SheetJS / Tesseract + vision) ─► chunk (≤1200 chars, page-bound, rows intact, 200 overlap)
       ─► embed locally (multilingual-e5-small, 384-d) ─► SQLite: chunks + vectors + FTS5 ─► briefing (cheap model)

question ─► rewrite follow-ups ─► hybrid retrieve (cosine top-30 + BM25 top-30 → reciprocal rank fusion → top 8, user-scoped)
         ─► relevance gate (nothing close → refuse, $0) ─► cache check ─► route model ─► stream answer with [n] citations
         ─► strip invalid citations ─► verify each claim against its sources ─► confidence score ─► save + show
```

| Piece | File |
|---|---|
| Model registry, prices, provider keys | `server/src/config.ts` |
| Schema (users, sessions, documents, chunks, FTS5, conversations, cache) | `server/src/db.ts` |
| Extraction for every format, PDF table rebuild, OCR | `server/src/extract.ts` |
| Chunking | `server/src/chunk.ts` |
| Local embeddings | `server/src/embed.ts` |
| Hybrid retrieval + RRF | `server/src/retrieve.ts` |
| Claude / Gemini adapters, vision | `server/src/llm.ts` |
| Claim verification + confidence | `server/src/grounding.ts` |
| Upload, versions, delete, ingestion queue | `server/src/documents.ts` |
| Chat: gate, cache, router, SSE stream | `server/src/chat.ts` |
| UI | `web/src/components/*` |

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/EVAL.md](docs/EVAL.md) · [docs/AI_SETUP.md](docs/AI_SETUP.md)

---

## Decisions and trade-offs

1. **Verify, don't trust (the one I'd defend hardest).** The model is told to cite, but citations from any LLM can be wrong. So the server checks: invalid `[n]` are stripped, and each sentence is checked against the passages it cites, with a hard rule that every number in the claim must appear in the source. For contracts and policies the dangerous errors are wrong figures, and this catches them deterministically, for free, on both providers. The result is shown as a score plus the exact statements to double-check, so users know *where* to look, not just *whether* to worry.
2. **Provider-neutral citations over Claude's native citations.** Claude's `search_result` citations are excellent, but Gemini has no equivalent. One `[n]` scheme with our own verification works for both and keeps the UI identical.
3. **Hybrid retrieval.** Embeddings understand "vacation days" ≈ "annual leave"; BM25 finds "Clause 4.2", "INV-2026-0419" and "1,250". Tables need the second. RRF fuses them without tuning score scales.
4. **Local embeddings (e5-small, multilingual).** $0 indexing, no second vendor seeing the documents, works for non-English files. Trade-off: weaker than the best hosted embedding models, and CPU-bound ingestion on very large uploads.
5. **SQLite (`node:sqlite`) + in-memory vector cache.** Zero infrastructure, one file to back up, transactional deletes. Brute-force cosine is fast to ~100k chunks per user. Upgrade path: sqlite-vec or Postgres + pgvector (noted in code).
6. **Replace, not keep, old versions.** The brief says answers must never come from the old version. Keeping history would add a way to fail that promise; we keep only the version number on old answers to flag them.
7. **Refuse early.** If nothing relevant is retrieved, we don't call an LLM at all. Cheaper, faster, and the model can't be tempted to answer from general knowledge. Thresholds were calibrated on real similarity scores (docs/EVAL.md).
8. **Cookie sessions through a same-origin proxy.** Next rewrites `/api/*` to Express, so the session cookie is first-party and httpOnly; no tokens in localStorage, no CORS.

## What I chose not to build, and why

- **Password reset, email verification, OAuth**: needs an email provider; out of scope for a 48h first version. Passwords are scrypt-hashed and auth is rate-limited.
- **Keeping old document versions / diffing versions**: valuable ("what changed in v2?") but conflicts with the safety promise unless designed carefully.
- **PPTX, legacy .doc, audio/video**: lower frequency for the stated users; each is an extractor away (see `.claude/skills/add-file-format`).
- **LLM re-ranking and LLM-judge verification**: would raise accuracy a little at real per-question cost and latency; the local verifier catches the highest-risk failures (wrong numbers) for free.
- **Automatic escalation to a stronger model on low confidence**: easy to add (the score exists); left out to keep latency predictable.
- **Dark mode, sharing, workspaces/teams**: not asked for; teams changes the privacy model.

## Biggest risks

1. **Confident wrong answers that pass verification.** The verifier checks numbers and word overlap, not meaning: "may terminate" vs "may not terminate" can both pass. Mitigations: strict prompt, visible passages, unsupported-claim list. Next step: negation/modal checks and an LLM judge for low scores.
2. **Retrieval misses on very long, repetitive documents** (500-page manuals with near-identical sections). Top-8 may miss the right one. Next: section-aware chunk titles, larger k with re-ranking.
3. **Data leaves the server for answering.** Passages go to Anthropic or Google under their API terms. Enterprise users may need a region-pinned or self-hosted model; the provider layer is one file.
4. **Prompt injection from third-party documents.** Mitigated (sources are delimited data, model told to ignore them, answers verified), not eliminated.
5. **Scale.** Single process, in-process ingestion queue, SQLite. Fine for a pilot; a real deployment needs a job queue, object storage for files, and Postgres.
6. **OCR quality.** Tesseract is English-only here; handwriting and poor scans depend on the vision model.

---

## Configuration

`server/.env` (see `.env.example`): `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` (at least one), optional `GEMINI_FAST_MODEL`,
`GEMINI_BEST_MODEL`, `PORT`, `DATA_DIR`, `MODEL_CACHE_DIR`, `MAX_UPLOAD_MB`. Web: `BACKEND_URL` (default `http://localhost:4000`, read at build time).

Gemini model IDs and prices change often; defaults are `gemini-3.5-flash` and `gemini-2.5-pro`, overridable by env. Prices in
`config.ts` are used for the cost display; verify them against your provider's pricing page.

## AI setup

See [docs/AI_SETUP.md](docs/AI_SETUP.md): the `CLAUDE.md`, project skills in `.claude/skills/`, the prompts the product uses, and where the AI was wrong and how it was caught.
