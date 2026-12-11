---
name: run-eval
description: Run and interpret TalkDoc's answer-accuracy evaluation against real models, or recalibrate the relevance thresholds. Use after changing prompts, retrieval, chunking, the embedding model or model routing.
---

- Free regression check first: `npm test` (mocked LLM).
- Real-model eval (costs cents; confirm with the user before running): `npm run eval`, or
  `EVAL_MODELS=claude-haiku-5-5 npm run eval` for one model. Cases live in `server/scripts/eval-cases.ts`.
- Read it as: Correct (answerable must contain expected strings + a citation; unanswerable must refuse), avg confidence on
  right vs wrong (a good scorer keeps these far apart), cost and latency per model.
- Any failure: open the failing case, ask the same question in the app, click the citations. Decide whether retrieval
  (wrong passage), generation (right passage, wrong answer) or the case itself is at fault before changing code.
- Changed the embedding model or chunking? Run `npx tsx scripts/calibrate.ts` and reset `RELEVANCE_GATE` (chat.ts) just
  below the lowest answerable score and above the off-topic ones; update `SIM_LOW/SIM_HIGH` (grounding.ts) and docs/EVAL.md.
- Paste the final table into docs/EVAL.md.
