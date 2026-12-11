import path from "node:path";
import { config } from "./config.js";

/**
 * Local multilingual embeddings (e5-small, 384 dims, ~120 MB, runs on CPU).
 * Document text never leaves the server for indexing, and indexing costs $0.
 */
const MODEL = "Xenova/multilingual-e5-small";
export const DIMS = 384;

type Extractor = (texts: string[], opts: { pooling: "mean"; normalize: boolean }) => Promise<{ data: Float32Array }>;
let extractor: Promise<Extractor> | null = null;

function load(): Promise<Extractor> {
  extractor ??= (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    env.cacheDir = config.cacheDir;
    return (await pipeline("feature-extraction", MODEL, { dtype: "q8" })) as unknown as Extractor;
  })();
  return extractor;
}

async function embed(texts: string[]): Promise<Float32Array[]> {
  const ex = await load();
  const out: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const batch = texts.slice(i, i + 16);
    const { data } = await ex(batch, { pooling: "mean", normalize: true });
    for (let j = 0; j < batch.length; j++) out.push(data.slice(j * DIMS, (j + 1) * DIMS));
  }
  return out;
}

// e5 is trained with these prefixes; leaving them out measurably hurts retrieval.
export const embedPassages = (texts: string[]) => embed(texts.map((t) => `passage: ${t}`));
export const embedQuery = async (q: string) => (await embed([`query: ${q}`]))[0];

/** Vectors are L2-normalised, so the dot product is the cosine similarity. */
export function cosine(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export const toBlob = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
export const fromBlob = (b: Uint8Array) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
