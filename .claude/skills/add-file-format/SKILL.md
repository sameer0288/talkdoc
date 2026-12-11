---
name: add-file-format
description: Add support for a new uploadable file type (e.g. PPTX, EPUB, legacy DOC) to TalkDoc's ingestion pipeline. Use when a user asks to support a new format or an upload is rejected as unsupported.
---

1. `server/src/extract.ts`: add the extension → MIME in `EXTENSIONS`, then a branch in `extract()` that returns
   `Page[]` (`page` number when the format has pages, a human `loc` label like "Slide 3" otherwise).
   Tables must come out as `a | b | c` rows, one row per line. Throw `ExtractError` with a sentence the user can act on.
2. Prefer an already-installed library; a new dependency needs a reason in the PR.
3. Add a small fixture to `server/test/fixtures/` (generate it in `scripts/make-fixtures.ts` if possible) with at least
   one table and one exact figure.
4. Run `npx tsx scripts/inspect.ts test/fixtures/<file>` and READ the chunks. Green tests are not enough (see docs/AI_SETUP.md).
5. Add a unit test for any parsing helper and an api.test.ts case asking for the exact figure.
6. Add the extension to `ACCEPT` in `web/src/components/DocsPanel.tsx` and to the README's supported list.
