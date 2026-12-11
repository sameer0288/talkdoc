/**
 * Accuracy eval against real models. Spends real API money (cents).
 *   npm run eval                       # every configured model
 *   EVAL_MODELS=claude-haiku-5-5 npm run eval
 * Ingests the fixtures into a throwaway data dir, asks every case, and scores:
 *   - answerable: all expected strings present AND at least one citation
 *   - unanswerable: the model refused ("I couldn't find this")
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "talkdoc-eval-"));
process.env.MODEL_CACHE_DIR ??= path.resolve("data/cache");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { availableModels } = await import("../src/config.js");
const { CASES } = await import("./eval-cases.js");
const { db } = await import("../src/db.js");
const { verifyProviders } = await import("../src/llm.js");
await verifyProviders();

const agent = request.agent(createApp());
await agent.post("/api/auth/signup").send({ email: "eval@example.com", password: "evaluation-only" });

const files = [...new Set(CASES.map((c) => c.file))];
const up = await files.reduce((r, f) => r.attach("files", path.resolve("test/fixtures", f)), agent.post("/api/documents"));
const ids: string[] = up.body.map((r: { document: { id: string } }) => r.document.id);
for (;;) {
  const docs = (await agent.get("/api/documents")).body as { id: string; status: string; name: string; error?: string }[];
  if (docs.every((d) => d.status !== "processing")) {
    for (const d of docs.filter((x) => x.status === "failed")) console.warn(`! ${d.name} failed: ${d.error}`);
    break;
  }
  await new Promise((r) => setTimeout(r, 500));
}
console.log(`Indexed ${ids.length} documents.\n`);

const only = process.env.EVAL_MODELS?.split(",");
if (!availableModels().length) throw new Error("No models configured. Set ANTHROPIC_API_KEY and/or GEMINI_API_KEY.");
// EVAL_MODELS=auto → only the Auto router row. EVAL_DELAY_MS paces requests for free-tier rate limits (e.g. 13000 for 5 req/min).
const models = availableModels().filter((m) => !only || only.includes(m.id));
const delay = Number(process.env.EVAL_DELAY_MS ?? 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const parse = (text: string) => {
  const ev: Record<string, unknown> = {};
  for (const b of text.split("\n\n")) {
    const e = b.match(/^event: (.*)$/m)?.[1];
    const d = b.match(/^data: (.*)$/m)?.[1];
    if (e && d) ev[e] = JSON.parse(d);
  }
  return ev as { done?: { content: string; meta: { cost: number; ms: number; confidence?: { score: number } } }; error?: { error: string } };
};

const rows: string[] = [];
for (const model of [{ id: "auto", label: "Auto router" }, ...models]) {
  let correct = 0;
  let cost = 0;
  let ms = 0;
  const confRight: number[] = [];
  const confWrong: number[] = [];
  const failures: string[] = [];
  for (const c of CASES) {
    db.exec("DELETE FROM answer_cache"); // measure the model, not the cache
    if (delay) await sleep(delay);
    const r = await agent
      .post("/api/chat")
      .send({ question: c.question, model: model.id })
      .buffer(true)
      .parse((res, cb) => {
        let s = "";
        res.on("data", (x: Buffer) => (s += x.toString()));
        res.on("end", () => cb(null, s));
      });
    let ev = parse(r.body as string);
    if (!ev.done && /rate limiting/i.test(ev.error?.error ?? "")) {
      await sleep(65_000);
      db.exec("DELETE FROM answer_cache");
      const r2 = await agent.post("/api/chat").send({ question: c.question, model: model.id }).buffer(true).parse((res, cb) => {
        let t = "";
        res.on("data", (x: Buffer) => (t += x.toString()));
        res.on("end", () => cb(null, t));
      });
      ev = parse(r2.body as string);
    }
    if (!ev.done) {
      failures.push(`${c.question} → ERROR ${ev.error?.error}`);
      continue;
    }
    const a = ev.done.content;
    const refused = /couldn't find this/i.test(a);
    const ok = c.expect ? !refused && c.expect.every((s) => a.includes(s)) && /\[\d/.test(a) : refused;
    if (ok) correct++;
    else failures.push(`${c.question} → ${a.slice(0, 140).replace(/\n/g, " ")}`);
    cost += ev.done.meta.cost;
    ms += ev.done.meta.ms;
    const score = ev.done.meta.confidence?.score;
    if (score !== undefined && c.expect) (ok ? confRight : confWrong).push(score);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : "-");
  const row = `| ${model.label} | ${correct}/${CASES.length} (${Math.round((100 * correct) / CASES.length)}%) | ${avg(confRight)} / ${avg(confWrong)} | $${cost.toFixed(4)} | ${(ms / CASES.length / 1000).toFixed(1)}s |`;
  rows.push(row);
  console.log(row);
  for (const f of failures) console.log(`    ✗ ${f}`);
}

console.log("\n| Model | Correct | Avg confidence (right / wrong) | Total cost | Avg latency |\n|---|---|---|---|---|");
console.log(rows.join("\n"));
try {
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
} catch {
  /* Windows keeps the SQLite file locked until exit; the OS temp folder cleans it up */
}
process.exit(0);
