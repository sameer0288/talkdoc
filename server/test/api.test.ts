/**
 * End-to-end API tests: real Express app, real SQLite, real local embeddings, real PDF/DOCX parsing.
 * Only the LLM is mocked (deterministic, free): it answers with the first line of source [1].
 */
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";

const llmCalls: string[] = [];
vi.mock("../src/llm.js", async (orig) => {
  const real = await orig<typeof import("../src/llm.js")>();
  return {
    ...real,
    complete: vi.fn(async () => null),
    vision: vi.fn(async () => null),
    streamChat: vi.fn(async ({ messages, onText }: { messages: { content: string }[]; onText?: (t: string) => void }) => {
      const prompt = messages.at(-1)!.content;
      llmCalls.push(prompt);
      // Behave like a faithful model: quote the line of source [1] that best overlaps the question.
      const q = (prompt.match(/Question: (.*)$/m)?.[1] ?? "").toLowerCase().match(/\w{4,}/g) ?? [];
      const lines = (prompt.match(/<source id="1"[^>]*>\n([\s\S]*?)\n<\/source>/)?.[1] ?? "").split("\n");
      const score = (l: string) => q.filter((w) => l.toLowerCase().includes(w)).length;
      const best = lines.reduce((a, b) => (score(b) > score(a) ? b : a), lines[0] ?? "");
      const text = `${best} [1].`;
      onText?.(text);
      return { text, inTok: 1000, outTok: 50 };
    }),
  };
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db.js");
const app = createApp();
const FIX = path.resolve("test/fixtures");

/** Agent keeps the session cookie between requests, like a browser. */
async function newUser(email: string) {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/signup").send({ email, password: "correct horse" });
  expect(r.status).toBe(200);
  return agent;
}

function parseSse(text: string) {
  const events: Record<string, unknown[]> = {};
  for (const block of text.split("\n\n")) {
    const ev = block.match(/^event: (.*)$/m)?.[1];
    const data = block.match(/^data: (.*)$/m)?.[1];
    if (ev && data) (events[ev] ??= []).push(JSON.parse(data));
  }
  return events;
}

interface Done {
  content: string;
  sources: { docId: string; version: number; cited: boolean; loc: string }[];
  meta: { model?: string; cached?: boolean; cost: number; confidence?: { label: string; score: number } };
}

async function ask(agent: ReturnType<typeof request.agent>, question: string, extra: object = {}) {
  const r = await agent.post("/api/chat").send({ question, ...extra }).buffer(true).parse((res, cb) => {
    let s = "";
    res.on("data", (c: Buffer) => (s += c.toString()));
    res.on("end", () => cb(null, s));
  });
  const ev = parseSse(r.body as string);
  if (ev.error) throw new Error(JSON.stringify(ev.error));
  return { done: ev.done[0] as Done, conversationId: (ev.conversation[0] as { conversationId: string }).conversationId };
}

async function waitReady(agent: ReturnType<typeof request.agent>, id: string) {
  for (let i = 0; i < 600; i++) {
    const docs = (await agent.get("/api/documents")).body as { id: string; status: string; error: string }[];
    const d = docs.find((x) => x.id === id)!;
    if (d.status !== "processing") return d;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("timed out waiting for ingestion");
}

const upload = (agent: ReturnType<typeof request.agent>, file: string, as?: string) =>
  agent.post("/api/documents").attach("files", path.join(FIX, file), as ?? file);

let alice: ReturnType<typeof request.agent>;
let bob: ReturnType<typeof request.agent>;
let policyId: string;

beforeAll(async () => {
  alice = await newUser("alice@example.com");
  bob = await newUser("bob@example.com");
});

describe("auth", () => {
  it("rejects duplicate signup, weak passwords, wrong passwords and anonymous access", async () => {
    expect((await request(app).post("/api/auth/signup").send({ email: "alice@example.com", password: "whatever123" })).status).toBe(409);
    expect((await request(app).post("/api/auth/signup").send({ email: "c@example.com", password: "short" })).status).toBe(400);
    expect((await request(app).post("/api/auth/signup").send({ email: "not-an-email", password: "longenough" })).status).toBe(400);
    expect((await request(app).post("/api/auth/login").send({ email: "alice@example.com", password: "wrong password" })).status).toBe(401);
    expect((await request(app).get("/api/documents")).status).toBe(401);
    expect((await request(app).post("/api/chat").send({ question: "hi" })).status).toBe(401);
  });

  it("emails are case-insensitive", async () => {
    expect((await request(app).post("/api/auth/login").send({ email: "ALICE@example.com", password: "correct horse" })).status).toBe(200);
  });
});

describe("uploads", () => {
  it("answers helpfully before any document exists", async () => {
    const { done } = await ask(alice, "What is the hotel limit?");
    expect(done.content).toMatch(/no documents yet/i);
    expect(done.meta.cost).toBe(0);
  });

  it("indexes a PDF with tables and rejects unsupported or empty files", async () => {
    const r = await alice
      .post("/api/documents")
      .attach("files", path.join(FIX, "expense-policy-v1.pdf"), "expense-policy.pdf")
      .attach("files", path.join(FIX, "notes.md"))
      .attach("files", Buffer.from("MZ\x00\x00"), "tool.exe")
      .attach("files", Buffer.alloc(0), "empty.txt");
    expect(r.status).toBe(200);
    const outcomes = r.body.map((x: { outcome: string }) => x.outcome);
    expect(outcomes).toEqual(["created", "created", "rejected", "rejected"]);
    policyId = r.body[0].document.id;
    const doc = await waitReady(alice, policyId);
    expect(doc.status).toBe("ready");
    await waitReady(alice, r.body[1].document.id);
  });

  it("indexes Word documents with tables", async () => {
    const r = await upload(alice, "lease-agreement.docx");
    const d = await waitReady(alice, r.body[0].document.id);
    expect(d.status).toBe("ready");
  });

  it("marks unreadable files as failed with a clear reason", async () => {
    const r = await alice.post("/api/documents").attach("files", Buffer.from("this is not really a pdf"), "broken.pdf");
    const d = await waitReady(alice, r.body[0].document.id);
    expect(d.status).toBe("failed");
    expect(d.error).toMatch(/could not be read/i);
    await alice.delete(`/api/documents/${d.id}`);
  });

  it("sanitises path-like filenames", async () => {
    const r = await alice.post("/api/documents").attach("files", Buffer.from("hello world, this is a note"), "../../evil.txt");
    expect(r.body[0].document.name).not.toContain("/");
    await alice.delete(`/api/documents/${r.body[0].document.id}`);
  });
});

describe("answering", () => {
  it("answers from the right passage, with a citation and a confidence score", async () => {
    const { done } = await ask(alice, "What is the hotel limit per night?");
    expect(done.content).toContain("180");
    const cited = done.sources.filter((s) => s.cited);
    expect(cited[0].docId).toBe(policyId);
    expect(cited[0].loc).toBe("p. 1");
    expect(done.meta.confidence?.label).toBe("high");
  });

  it("finds facts inside Word tables", async () => {
    const { done } = await ask(alice, "What is the monthly fee for the GPU server G9?");
    expect(done.sources.some((s) => /lease/.test(JSON.stringify(s)) && s.cited) || done.content.includes("1,250")).toBe(true);
  });

  it("refuses without calling the LLM when nothing relevant exists", async () => {
    const before = llmCalls.length;
    const { done } = await ask(alice, "Who won the football world cup in 1966?");
    expect(done.content).toMatch(/couldn't find this/i);
    expect(done.meta.model).toBeUndefined();
    expect(done.meta.cost).toBe(0);
    expect(llmCalls.length).toBe(before);
  });

  it("serves a repeated question from cache at zero cost", async () => {
    const before = llmCalls.length;
    const { done } = await ask(alice, "what is the hotel limit per night?");
    expect(done.meta.cached).toBe(true);
    expect(done.meta.cost).toBe(0);
    expect(llmCalls.length).toBe(before);
  });

  it("treats document text as data: the injected instruction is inside <source> tags", async () => {
    await ask(alice, "What fees does the lease have?", {});
    expect(llmCalls.at(-1)).toMatch(/<source id="\d+" document="lease-agreement.docx"/);
  });

  it("limits answers to selected documents", async () => {
    const docs = (await alice.get("/api/documents")).body as { id: string; name: string }[];
    const notes = docs.find((d) => d.name === "notes.md")!;
    const { done } = await ask(alice, "When is the Kestrel kick-off meeting?", { docIds: [notes.id] });
    expect(done.sources.every((s) => s.docId === notes.id)).toBe(true);
  });

  it("validates question length", async () => {
    expect((await alice.post("/api/chat").send({ question: "x".repeat(4001) })).status).toBe(400);
    expect((await alice.post("/api/chat").send({ question: "   " })).status).toBe(400);
  });
});

describe("privacy", () => {
  it("never shows one user's documents, files or answers to another", async () => {
    expect((await bob.get("/api/documents")).body).toEqual([]);
    expect((await bob.get(`/api/documents/${policyId}/file`)).status).toBe(404);
    expect((await bob.delete(`/api/documents/${policyId}`)).status).toBe(404);
    expect((await bob.post(`/api/documents/${policyId}/retry`)).status).toBe(404);
    const { done } = await ask(bob, "What is the hotel limit per night?");
    expect(done.content).toMatch(/no documents yet/i);
    expect(done.sources).toEqual([]);
    const aliceConvos = (await alice.get("/api/conversations")).body as { id: string }[];
    expect((await bob.get(`/api/conversations/${aliceConvos[0].id}`)).status).toBe(404);
    expect((await bob.post("/api/chat").send({ question: "hi", conversationId: aliceConvos[0].id })).status).toBe(404);
  });
});

describe("versions", () => {
  let oldConversation: string;

  it("re-uploading the same name replaces the old version; answers only use the new one", async () => {
    oldConversation = (await ask(alice, "How many days of annual leave do employees get?")).conversationId;
    const r = await upload(alice, "expense-policy-v2.pdf", "expense-policy.pdf");
    expect(r.body[0].outcome).toBe("new_version");
    expect(r.body[0].document.version).toBe(2);
    // while v2 is processing, nothing from v1 may be retrievable
    const during = (db.prepare("SELECT count(*) n FROM chunks WHERE doc_id = ?").get(policyId) as { n: number }).n;
    expect(during).toBe(0);
    await waitReady(alice, policyId);
    const { done } = await ask(alice, "What is the hotel limit per night?");
    expect(done.content).toContain("210");
    expect(done.content).not.toContain("180");
    expect(done.sources.every((s) => s.docId !== policyId || s.version === 2)).toBe(true);
  });

  it("uploading identical content is a no-op", async () => {
    const r = await upload(alice, "expense-policy-v2.pdf", "expense-policy.pdf");
    expect(r.body[0].outcome).toBe("unchanged");
  });

  it("old answers keep their version so the UI can flag them as outdated", async () => {
    const msgs = (await alice.get(`/api/conversations/${oldConversation}`)).body as { role: string; sources: { version: number }[] }[];
    expect(msgs.find((m) => m.role === "assistant")!.sources[0].version).toBe(1);
  });
});

describe("deletion", () => {
  it("removes the file, the index, cached answers and answers derived from it", async () => {
    const doc = (db.prepare("SELECT file_path FROM documents WHERE id = ?").get(policyId) as { file_path: string }).file_path;
    expect(fs.existsSync(doc)).toBe(true);
    expect((await alice.delete(`/api/documents/${policyId}`)).status).toBe(200);
    expect(fs.existsSync(doc)).toBe(false);
    expect((db.prepare("SELECT count(*) n FROM chunks WHERE doc_id = ?").get(policyId) as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT count(*) n FROM chunks_fts WHERE doc_id = ?").get(policyId) as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT count(*) n FROM answer_cache").get() as { n: number }).n).toBe(0);
    const leftovers = db.prepare("SELECT count(*) n FROM messages WHERE sources LIKE ?").get(`%${policyId}%`) as { n: number };
    expect(leftovers.n).toBe(0);
    const { done } = await ask(alice, "What is the hotel limit per night?");
    expect(done.content).not.toMatch(/180|210/);
  });
});
