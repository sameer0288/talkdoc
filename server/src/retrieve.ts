import { db } from "./db.js";
import { cosine, embedQuery, fromBlob } from "./embed.js";

export interface Hit {
  chunkId: number;
  docId: string;
  docName: string;
  version: number;
  page: number | null;
  loc: string;
  text: string;
  /** cosine similarity of the query to this chunk */
  sim: number;
  /** fused rank score (reciprocal rank fusion) */
  score: number;
  keyword: boolean;
}

// shortcut: vectors cached in process memory per document; for >~200k chunks per user move to a vector index (sqlite-vec / pgvector).
const vecCache = new Map<string, { ids: number[]; vecs: Float32Array[] }>();
export const invalidateVectors = (docId: string) => vecCache.delete(docId);

function vectorsFor(docId: string) {
  let v = vecCache.get(docId);
  if (!v) {
    const rows = db.prepare("SELECT id, embedding FROM chunks WHERE doc_id = ?").all(docId) as { id: number; embedding: Uint8Array }[];
    v = { ids: rows.map((r) => r.id), vecs: rows.map((r) => fromBlob(r.embedding)) };
    vecCache.set(docId, v);
  }
  return v;
}

const STOP = new Set(
  "a an and are as at be by can do does for from has have how i in is it its me my of on or our so than that the their them then there these this to was we were what when where which who why will with you your".split(" "),
);

/** User text → safe FTS5 query: quoted terms OR'ed, so punctuation can't break the syntax. */
export function ftsQuery(q: string): string | null {
  const terms = [...new Set(q.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.\-_/]*/gu) ?? [])]
    .map((t) => t.replace(/[.\-_/]+$/, ""))
    .filter((t) => t.length > 1 && !STOP.has(t));
  return terms.length ? terms.map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ") : null;
}

/** Reciprocal rank fusion: robust to the two retrievers having incomparable score scales. */
export function rrf(lists: number[][], k = 60): Map<number, number> {
  const out = new Map<number, number>();
  for (const list of lists) list.forEach((id, rank) => out.set(id, (out.get(id) ?? 0) + 1 / (k + rank + 1)));
  return out;
}

/**
 * Hybrid retrieval over the user's own ready documents: dense vectors (meaning) + BM25 (exact terms,
 * numbers, clause ids, table cells), fused with RRF. Every query is scoped by user_id.
 */
export async function retrieve(userId: string, query: string, docIds: string[] | null, k = 8): Promise<{ hits: Hit[]; topSim: number }> {
  const docs = (
    db.prepare("SELECT id, name, version FROM documents WHERE user_id = ? AND status = 'ready'").all(userId) as {
      id: string;
      name: string;
      version: number;
    }[]
  ).filter((d) => !docIds?.length || docIds.includes(d.id));
  if (!docs.length) return { hits: [], topSim: 0 };
  const docMap = new Map(docs.map((d) => [d.id, d]));

  const qv = await embedQuery(query);
  const sims = new Map<number, number>();
  for (const d of docs) {
    const { ids, vecs } = vectorsFor(d.id);
    ids.forEach((id, i) => sims.set(id, cosine(qv, vecs[i])));
  }
  const dense = [...sims.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([id]) => id);

  let keyword: number[] = [];
  const fq = ftsQuery(query);
  if (fq) {
    const placeholders = docs.map(() => "?").join(",");
    keyword = (
      db
        .prepare(`SELECT chunk_id FROM chunks_fts WHERE chunks_fts MATCH ? AND doc_id IN (${placeholders}) ORDER BY bm25(chunks_fts) LIMIT 30`)
        .all(fq, ...docs.map((d) => d.id)) as { chunk_id: number }[]
    ).map((r) => Number(r.chunk_id));
  }
  const kwSet = new Set(keyword);

  const fused = [...rrf([dense, keyword]).entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
  if (!fused.length) return { hits: [], topSim: 0 };

  const ids = fused.map(([id]) => id);
  const rows = db
    .prepare(`SELECT id, doc_id, page, loc, text FROM chunks WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as { id: number; doc_id: string; page: number | null; loc: string; text: string }[];
  const byId = new Map(rows.map((r) => [r.id, r]));

  const hits = fused
    .filter(([id]) => byId.has(id))
    .map(([id, score]) => {
      const r = byId.get(id)!;
      const d = docMap.get(r.doc_id)!;
      return {
        chunkId: id,
        docId: r.doc_id,
        docName: d.name,
        version: d.version,
        page: r.page,
        loc: r.loc,
        text: r.text,
        sim: sims.get(id) ?? 0,
        score,
        keyword: kwSet.has(id),
      };
    });
  return { hits, topSim: Math.max(0, ...hits.map((h) => h.sim)) };
}
