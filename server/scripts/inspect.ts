/** Debug helper: show how files are extracted and chunked. Usage: npx tsx scripts/inspect.ts <file>... */
import { chunkPages } from "../src/chunk.js";
import { extract, mimeFor } from "../src/extract.js";

for (const f of process.argv.slice(2)) {
  const mime = mimeFor(f);
  if (!mime) {
    console.log(`== ${f}: unsupported type`);
    continue;
  }
  const ex = await extract(f, mime, (p) => console.log(`   ${p}`));
  const chunks = chunkPages(ex.pages);
  console.log(`== ${f} method=${ex.method} pages=${ex.pages.length} chunks=${chunks.length}`);
  for (const c of chunks) console.log(`--- [${c.loc}]\n${c.text}`);
}
