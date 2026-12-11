import { describe, expect, it } from "vitest";
import { chunkPages } from "../src/chunk.js";
import { htmlToText, pdfItemsToText, splitPageMarkers, mimeFor } from "../src/extract.js";
import { assess, citedNumbers, claims, isSupported, NOT_FOUND, stripInvalidCitations } from "../src/grounding.js";
import { ftsQuery, rrf } from "../src/retrieve.js";
import { routeModel } from "../src/chat.js";

const item = (str: string, x: number, y: number, width = str.length * 5) => ({ str, transform: [1, 0, 0, 1, x, y], width, height: 10 });

describe("extraction", () => {
  it("rebuilds PDF table rows with column separators", () => {
    const text = pdfItemsToText([item("Hotel", 50, 500), item("USD 180", 250, 500), item("Meals", 50, 480), item("USD 60", 250, 480)]);
    expect(text).toBe("Hotel | USD 180\nMeals | USD 60");
  });

  it("joins words on the same line with spaces, not separators", () => {
    expect(pdfItemsToText([item("Late", 50, 500, 20), item("claims", 72, 500)])).toBe("Late claims");
  });

  it("keeps Word/HTML table cells on one row even when cells contain paragraphs", () => {
    const t = htmlToText("<table><tr><td><p>Item</p></td><td><p>Fee</p></td></tr><tr><td><p>GPU</p></td><td><p>EUR 1,250</p></td></tr></table>");
    expect(t).toBe("Item | Fee\nGPU | EUR 1,250");
  });

  it("strips scripts and decodes entities", () => {
    expect(htmlToText("<script>alert(1)</script><p>A &amp; B</p>")).toBe("A & B");
  });

  it("splits vision OCR output back into pages", () => {
    const pages = splitPageMarkers("=== Page 1 ===\nfirst\n=== Page 2 ===\nsecond");
    expect(pages.map((p) => [p.page, p.text])).toEqual([
      [1, "first"],
      [2, "second"],
    ]);
  });

  it("maps extensions case-insensitively and rejects unknown ones", () => {
    expect(mimeFor("Report.PDF")).toBe("application/pdf");
    expect(mimeFor("malware.exe")).toBeUndefined();
    expect(mimeFor("noext")).toBeUndefined();
  });
});

describe("chunking", () => {
  it("never crosses pages and keeps page numbers", () => {
    const chunks = chunkPages([
      { page: 1, loc: "p. 1", text: "a".repeat(50) },
      { page: 2, loc: "p. 2", text: "b".repeat(50) },
    ]);
    expect(chunks.map((c) => c.page)).toEqual([1, 2]);
  });

  it("splits long pages with overlap and keeps table rows whole", () => {
    const rows = Array.from({ length: 80 }, (_, i) => `Row ${i} | value ${i * 10} | note`);
    const chunks = chunkPages([{ page: 1, loc: "p. 1", text: rows.join("\n") }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) for (const line of c.text.split("\n")) expect(line).toMatch(/^Row \d+ \| value \d+ \| note$/);
    // overlap: the last row of chunk 0 appears again at the start of chunk 1
    const last = chunks[0].text.split("\n").at(-1)!;
    expect(chunks[1].text).toContain(last);
  });

  it("hard-splits a single giant line instead of dropping it", () => {
    const chunks = chunkPages([{ page: null, loc: "Document", text: "x".repeat(5000) }]);
    expect(chunks.reduce((n, c) => n + c.text.length, 0)).toBeGreaterThanOrEqual(5000);
  });

  it("drops empty pages", () => {
    expect(chunkPages([{ page: 1, loc: "p. 1", text: "   \n  " }])).toEqual([]);
  });
});

describe("retrieval helpers", () => {
  it("builds a safe FTS query from hostile input", () => {
    expect(ftsQuery('What is "the" hotel limit? OR NEAR(*)')).toBe('"hotel" OR "limit" OR "near"');
    expect(ftsQuery("?? !!")).toBeNull();
  });

  it("keeps clause numbers and amounts as terms", () => {
    expect(ftsQuery("clause 4.2 EUR 1,250")).toContain('"4.2"');
  });

  it("fuses rankings so items found by both retrievers win", () => {
    const fused = [...rrf([[1, 2, 3], [3, 4]]).entries()].sort((a, b) => b[1] - a[1]);
    expect(fused[0][0]).toBe(3);
  });
});

describe("grounding", () => {
  const src = ["Hotel (per night) | USD 180 | Major cities +20%", "Claims must be submitted within 30 days of the end of the trip."];

  it("parses citation lists and ranges", () => {
    expect(citedNumbers("a [1] b [2, 3] c [4-5]")).toEqual([1, 2, 3, 4, 5]);
  });

  it("strips citations to sources that were never provided", () => {
    expect(stripInvalidCitations("Fact [1]. Invented [7]. Mixed [2, 9].", 2)).toBe("Fact [1]. Invented . Mixed [2].");
  });

  it("accepts a claim whose numbers and words appear in the source", () => {
    expect(isSupported("The hotel limit is USD 180 per night [1].", [src[0]])).toBe(true);
  });

  it("rejects a claim with a number that is not in the source", () => {
    expect(isSupported("The hotel limit is USD 210 per night [1].", [src[0]])).toBe(false);
  });

  it("rejects a claim with no cited source", () => {
    expect(isSupported("The hotel limit is USD 180.", [])).toBe(false);
  });

  it("skips headings and filler when extracting claims", () => {
    expect(claims("## Summary\nHere is what I found:\nThe limit is USD 180 per night [1].")).toHaveLength(1);
  });

  it("scores a fully grounded answer high and a fabricated one low", () => {
    const good = assess("The hotel limit is USD 180 per night [1]. Claims are due within 30 days of the trip [2].", src, 0.87);
    const bad = assess("The hotel limit is USD 250 per night [1]. Claims are due within 90 days [2].", src, 0.87);
    expect(good.label).toBe("high");
    expect(bad.score).toBeLessThan(40);
    expect(bad.unsupported).toHaveLength(2);
  });

  it("labels an explicit not-found answer as none", () => {
    expect(assess(`${NOT_FOUND} The documents cover travel only.`, src, 0.7).label).toBe("none");
  });
});

describe("model routing", () => {
  const hit = (docId: string) => ({ docId }) as never;
  it("uses the cheap model for simple lookups", () => {
    expect(routeModel("What is the hotel limit?", [hit("a")], "auto")?.model.tier).toBe("fast");
  });
  it("escalates for comparisons and cross-document questions", () => {
    expect(routeModel("Compare v1 and v2 limits", [hit("a")], "auto")?.model.tier).toBe("balanced");
    expect(routeModel("Summarise risks across all documents", [hit("a")], "auto")?.model.tier).toBe("balanced");
  });
  it("does not escalate just because retrieval touched several documents", () => {
    expect(routeModel("hotel limit?", [hit("a"), hit("b"), hit("c")], "auto")?.model.tier).toBe("fast");
  });
  it("honours an explicit choice and ignores unknown model ids", () => {
    expect(routeModel("x", [], "claude-opus-5-5")?.model.id).toBe("claude-opus-5-5");
    expect(routeModel("x", [], "gpt-nonexistent")?.route).toMatch(/Auto/);
  });
});
