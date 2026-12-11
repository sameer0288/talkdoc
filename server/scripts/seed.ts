/**
 * Creates the demo reviewer account and loads the sample documents into it.
 *   npm run seed          (works with the API stopped; uses the same DATA_DIR as the server)
 * Safe to re-run: existing account is reused, unchanged documents are skipped.
 * These credentials are for LOCAL demos only. Never seed them on a public deployment holding real data.
 */
import path from "node:path";

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");

export const DEMO = { email: "reviewer@talkdoc.test", password: "Review-TalkDoc-2026" };
const FILES = ["expense-policy-v1.pdf", "lease-agreement.docx", "invoice.png", "notes.md"];

const agent = request.agent(createApp());
let r = await agent.post("/api/auth/signup").send(DEMO);
if (r.status === 409) r = await agent.post("/api/auth/login").send(DEMO);
if (r.status !== 200) throw new Error(`Could not create or sign in the demo account: ${JSON.stringify(r.body)}`);

const up = await FILES.reduce(
  (req, f) => req.attach("files", path.resolve("test/fixtures", f), f === "expense-policy-v1.pdf" ? "expense-policy.pdf" : f),
  agent.post("/api/documents"),
);
for (const x of up.body as { name: string; outcome: string }[]) console.log(`  ${x.outcome.padEnd(10)} ${x.name}`);

for (;;) {
  const docs = (await agent.get("/api/documents")).body as { name: string; status: string; error?: string }[];
  if (docs.every((d) => d.status !== "processing")) {
    for (const d of docs) console.log(`  ${d.status.padEnd(10)} ${d.name}${d.error ? ` (${d.error})` : ""}`);
    break;
  }
  await new Promise((res) => setTimeout(res, 500));
}
console.log(`\nDemo login:  ${DEMO.email}  /  ${DEMO.password}`);
process.exit(0);
