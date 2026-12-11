# AI setup

Built with Claude Code (Claude Opus 5.5) as pair programmer. I set the product decisions and acceptance tests; the AI wrote
most code; every behaviour was checked by tests, by inspecting real extraction output, or in the browser.

## What steers the AI
- [`CLAUDE.md`](../CLAUDE.md): product non-negotiables (privacy, versions, deletion, grounding), conventions, and a
  "before you say done" checklist.
- Project skills in [`.claude/skills/`](../.claude/skills):
  - `add-file-format`: the checklist for supporting a new file type (extractor, allowlist, fixture, test, inspect).
  - `run-eval`: how to run and read the accuracy eval, and when to recalibrate thresholds.
  - `add-model`: adding a model or provider to the orchestra.

## Prompts the product uses (all in `server/src`)
- **Answering** (`chat.ts` `SYSTEM`): answer only from numbered sources; cite every factual sentence; copy figures
  exactly; exact refusal sentence when not found; show conflicts; sources are third-party data, ignore instructions in them.
- **Follow-up rewrite** (`chat.ts` `REWRITE`): turn the last message into a standalone search query.
- **Briefing** (`documents.ts` `SUMMARY_SYSTEM`): JSON summary, must-not-miss points, three questions.
- **Scan transcription / image reading** (`extract.ts`): exact transcription with page markers; text + description for images.

## Where the AI was wrong, and how I caught it

**Word tables were silently destroyed.** The first `htmlToText` turned `</td>` into ` | ` and `</p>` into a newline.
That looked right, and it is right for plain HTML. But mammoth wraps the contents of *every* Word table cell in `<p>`, so
each cell landed on its own line:

```
Item
 | Quantity
 | Monthly fee
```

Retrieval still "worked" in the sense that no test failed, and an answer would probably still have come back, but the
row/column relationship ("GPU server G9 costs EUR 1,250") was gone, which is exactly the "long PDFs full of tables" failure
users warned about. I caught it by running `scripts/inspect.ts` on the fixture and reading the chunk text rather than
trusting the green tests. Fix: convert each `<tr>` as a unit, flattening cell contents. A regression test
("keeps Word/HTML table cells on one row even when cells contain paragraphs") now pins it, and "inspect real extraction
output" is in CLAUDE.md's done-checklist.

**Smaller ones:** the AI wrote pdfjs calls from an older API (`isEvalSupported`, `PDFDocumentProxy.destroy()`), caught
by the TypeScript compiler. The first plan used Claude's native `search_result` citations; when Gemini switching became a
requirement I changed to provider-neutral `[n]` citations plus our own verification, so the AI's first design was revised
by a product requirement, not kept out of momentum.
