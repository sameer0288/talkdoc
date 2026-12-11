---
name: add-model
description: Add a model or a whole provider to TalkDoc's switchable model orchestra (Claude, Gemini, ...). Use when asked to add, swap or reprice a model.
---

- New model of an existing provider: add a row to `MODELS` in `server/src/config.ts` (id, label, provider, tier, USD per
  1M input/output tokens). Verify the exact model id and price on the provider's docs; never guess ids.
- New provider: add it to `Provider`, `hasProvider`, then one branch each in `streamChat`, `vision` and
  `friendlyLlmError` in `server/src/llm.ts`. Keep `[n]` citations provider-neutral; don't use provider-specific citation features.
- Auto routing picks by `tier` (`fast` for lookups, `balanced` then `best` for reasoning); the cheapest `fast` model is
  also the utility model for briefings, query rewrites and vision OCR.
- Run `npm test`, then `EVAL_MODELS=<id> npm run eval` (with the user's OK) and add the row to docs/EVAL.md.
