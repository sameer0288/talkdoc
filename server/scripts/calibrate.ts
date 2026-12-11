/** Prints the best cosine similarity for answerable vs unanswerable questions, to set RELEVANCE_GATE and SIM_LOW/HIGH. */
import { chunkPages } from "../src/chunk.js";
import { cosine, embedPassages, embedQuery } from "../src/embed.js";
import { extract, mimeFor } from "../src/extract.js";
import { CASES } from "./eval-cases.js";

const files = [...new Set(CASES.map((c) => c.file))];
const chunks = [];
for (const f of files) {
  const ex = await extract(`test/fixtures/${f}`, mimeFor(f)!);
  chunks.push(...chunkPages(ex.pages).map((c) => `${f} (${c.loc})\n${c.text}`));
}
const vecs = await embedPassages(chunks);
for (const c of CASES) {
  const q = await embedQuery(c.question);
  const top = Math.max(...vecs.map((v) => cosine(q, v)));
  console.log(`${c.expect ? "ANS " : "NONE"} ${top.toFixed(3)}  ${c.question}`);
}
