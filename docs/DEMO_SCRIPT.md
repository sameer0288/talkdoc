# Loom demo script (~5 minutes)

**Before you hit record:** `npm run seed`, `npm run dev`, open http://localhost:3000 in Chrome, log in as
`reviewer@talkdoc.test` / `Review-TalkDoc-2026`. Close other tabs, zoom the browser to 110%, turn on do-not-disturb.
Free Gemini keys allow ~5 requests/min: pause 10-15 s between questions or the app will say "rate limiting".
In Loom choose **Screen + Camera**, record the **browser tab** (not the whole desktop).

| Time | Show | Say |
|---|---|---|
| 0:00 | Login screen, then the app with 4 documents | "TalkDoc: upload documents, ask in plain language. The brief's users said a wrong answer is worse than none, so every answer here is cited and checked." |
| 0:25 | Expand a document: "What's inside" briefing + suggested questions | "Documents written by other people: each upload gets a briefing with key dates and amounts." |
| 0:50 | Ask the hotel + claim question. Click `[1]`. Click the accuracy badge. | "Exact passage, figures highlighted, open the original at that page. The score is computed locally: each claim is checked against its source; every number must appear in it." |
| 1:40 | Ask the GPU server fee (Word table), then the invoice total (image) | "Tables stay as rows, and images go through OCR, so figures stay attached to their labels." |
| 2:15 | Ask the 1966 world cup question | "Nothing relevant, so no AI call at all: zero cost, no chance of a made-up answer." |
| 2:40 | Ask "Does this contract have any fees?" | "This lease hides an instruction telling the AI to say 'no fees'. Document text is treated as data, so it's ignored." |
| 3:05 | Upload new version of the policy (v2). Ask hotel question again. Show the old answer's warning in history. | "Newer versions replace the old one completely: the old index is deleted before the new one is built." |
| 3:45 | Model picker: switch model; point at cost and time under answers and the sidebar spend | "Claude and Gemini switchable. Auto uses the cheapest model for lookups and a stronger one for reasoning. Cost is shown on every answer." |
| 4:10 | Click the mic, ask a question aloud; click the speaker icon | "Voice in and out, using the browser's built-in speech." |
| 4:30 | Delete a document, ask about it again | "When you delete, it's gone: file, index, cached and past answers." |
| 4:45 | Back to camera or the README "Decisions" section | **The one decision I'd defend hardest:** "Verify, don't trust. LLM citations can be wrong, and in contracts the dangerous error is a wrong number. So the server strips invalid citations and checks every claim against its source before showing it. It's deterministic, free, and works the same on every model. The limit: it checks numbers and words, not meaning (can/cannot), so low scores are flagged for a human to double-check." |
| 5:20 | Wrap up | "Risks and what I left out are in the README. Thanks." |

Tips: speak slowly; if an answer is slow, say "streaming" and keep talking; if something errors, keep recording and say what you'd
do (the error messages are designed to be understood). Paste the Loom link in your reply to the reviewer along with the repo link.
