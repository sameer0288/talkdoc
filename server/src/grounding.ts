/**
 * Post-answer verification, done locally with no extra LLM call:
 *  1. every [n] citation must point at a source we actually sent (invalid ones are stripped);
 *  2. every factual sentence is checked against the sources it cites: all numbers must appear
 *     verbatim and most content words must be present;
 *  3. the share of verified claims plus retrieval strength gives an estimated-accuracy score.
 * It is a heuristic, not proof: it catches invented numbers and unsupported claims cheaply.
 */

export const NOT_FOUND = "I couldn't find this in your documents.";

const STOP = new Set(
  "the and for are but not you all any can had her was one our out day get has him his how man new now old see two way who boy did its let put say she too use that with have this will your from they know want been good much some time very when come here just like long make many more only over such take than them well were what which their there these would about could other into also each most should while where after before being under between does then those both".split(
    " ",
  ),
);

const CITE_RE = /\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g;

export function citedNumbers(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(CITE_RE))
    for (const part of m[1].split(/\s*,\s*/)) {
      const [a, b] = part.split(/\s*[–-]\s*/).map(Number);
      for (let n = a; n <= (b ?? a) && n - a < 20; n++) out.add(n);
    }
  return [...out];
}

/** Remove citations to sources that don't exist, e.g. "[9]" when only 6 were provided. */
export function stripInvalidCitations(text: string, sourceCount: number): string {
  return text.replace(CITE_RE, (_m, inner: string) => {
    const keep = citedNumbers(`[${inner}]`).filter((n) => n >= 1 && n <= sourceCount);
    return keep.length ? `[${keep.join(", ")}]` : "";
  });
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const numbersIn = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, ""));
const words = (s: string) => (norm(s).match(/\p{L}[\p{L}'-]{2,}/gu) ?? []).filter((w) => !STOP.has(w));
const stem = (w: string) => (w.length > 5 ? w.slice(0, 5) : w);

export function isSupported(sentence: string, sources: string[]): boolean {
  if (!sources.length) return false;
  const claim = sentence.replace(CITE_RE, " ");
  const src = norm(sources.join("\n"));
  const srcNums = new Set(numbersIn(src));
  // Every number in the claim (amounts, dates, percentages) must exist in a cited source.
  if (!numbersIn(claim).every((n) => srcNums.has(n))) return false;
  const ws = words(claim);
  if (!ws.length) return true;
  const srcStems = new Set(words(src).map(stem));
  const hit = ws.filter((w) => srcStems.has(stem(w))).length;
  return hit / ws.length >= 0.5;
}

/** Split an answer into checkable claims, each with the citations of its paragraph. */
export function claims(answer: string): { text: string; cites: number[] }[] {
  const out: { text: string; cites: number[] }[] = [];
  for (const para of answer.split(/\n+/)) {
    const line = para.trim();
    if (!line || /^#{1,6}\s/.test(line) || /^\|?[\s:|-]+\|?$/.test(line)) continue;
    const paraCites = citedNumbers(line);
    const sentences = line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(*])/);
    for (const s of sentences) {
      const plain = s.replace(CITE_RE, "").replace(/[*_`>|•-]/g, " ").trim();
      // Skip connective filler ("Here is what I found:") that carries no checkable fact.
      if (plain.length < 25 && !/\d/.test(plain)) continue;
      if (/:\s*$/.test(plain) && !/\d/.test(plain)) continue;
      const own = citedNumbers(s);
      out.push({ text: plain, cites: own.length ? own : paraCites });
    }
  }
  return out;
}

export interface Confidence {
  score: number; // 0-100
  label: "high" | "medium" | "low" | "none";
  claims: number;
  supported: number;
  retrieval: number; // 0-1
  unsupported: string[];
}

// e5 cosine similarities live in a narrow band; these bounds were calibrated on the eval set (see docs/EVAL.md).
const SIM_LOW = 0.78;
const SIM_HIGH = 0.88;
export const retrievalStrength = (topSim: number) => Math.min(1, Math.max(0, (topSim - SIM_LOW) / (SIM_HIGH - SIM_LOW)));

export function assess(answer: string, sources: string[], topSim: number): Confidence {
  const retrieval = retrievalStrength(topSim);
  if (answer.includes(NOT_FOUND.slice(0, 25)) && answer.length < NOT_FOUND.length + 160)
    return { score: 0, label: "none", claims: 0, supported: 0, retrieval, unsupported: [] };
  const cs = claims(answer);
  const unsupported: string[] = [];
  let supported = 0;
  for (const c of cs) {
    const texts = c.cites.map((n) => sources[n - 1]).filter(Boolean);
    if (isSupported(c.text, texts)) supported++;
    else unsupported.push(c.text);
  }
  const grounded = cs.length ? supported / cs.length : 0;
  const score = Math.round(100 * (0.3 * retrieval + 0.7 * grounded));
  const label = score >= 75 ? "high" : score >= 50 ? "medium" : "low";
  return { score, label, claims: cs.length, supported, retrieval, unsupported: unsupported.slice(0, 5) };
}
