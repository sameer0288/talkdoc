import type { Page } from "./extract.js";

export interface Chunk {
  page: number | null;
  loc: string;
  text: string;
}

const MAX = 1200; // chars, ~300 tokens: small enough for precise citations, big enough to hold a table block
const OVERLAP = 200;

/**
 * Split pages into overlapping chunks on line boundaries. Lines are never split unless a single
 * line is longer than MAX, so table rows ("a | b | c") stay intact. Chunks never cross pages,
 * which keeps every citation pointing at exactly one page.
 */
export function chunkPages(pages: Page[]): Chunk[] {
  const out: Chunk[] = [];
  for (const p of pages) {
    const lines = p.text
      .split("\n")
      .flatMap((l) => (l.length <= MAX ? [l] : (l.match(new RegExp(`[\\s\\S]{1,${MAX}}`, "g")) ?? [])));
    let cur: string[] = [];
    let len = 0;
    const flush = () => {
      const text = cur.join("\n").trim();
      if (text.length >= 20 || (text && out.every((c) => c.loc !== p.loc))) out.push({ page: p.page, loc: p.loc, text });
    };
    for (const line of lines) {
      if (len + line.length + 1 > MAX && len > 0) {
        flush();
        // carry the tail as overlap so a fact split across the boundary is still retrievable
        const tail: string[] = [];
        let tlen = 0;
        for (let i = cur.length - 1; i >= 0 && tlen + cur[i].length <= OVERLAP; i--) {
          tail.unshift(cur[i]);
          tlen += cur[i].length + 1;
        }
        cur = tail;
        len = tlen;
      }
      cur.push(line);
      len += line.length + 1;
    }
    flush();
  }
  return out;
}
