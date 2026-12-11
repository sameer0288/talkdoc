import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { config } from "./config.js";
import { vision } from "./llm.js";

export interface Page {
  /** 1-based page number when the format has pages (PDF), else null */
  page: number | null;
  /** Human label shown in citations: "p. 3", "Sheet: Q1", "Image" */
  loc: string;
  text: string;
}

export interface Extracted {
  pages: Page[];
  method: string;
  cost: { inTok: number; outTok: number };
}

export class ExtractError extends Error {}

export const EXTENSIONS: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".json": "application/json",
  ".html": "text/html",
  ".htm": "text/html",
  ".xml": "application/xml",
  ".rtf": "application/rtf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
};

export const mimeFor = (name: string) => EXTENSIONS[path.extname(name).toLowerCase()];

/** HTML → text that keeps table rows as "a | b | c" lines, so tables survive chunking. */
export function htmlToText(html: string): string {
  const inline = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_m, row: string) => {
      const cells = [...row.matchAll(/<(td|th)[^>]*>([\s\S]*?)<\/\1>/gi)].map((c) => inline(c[2]));
      return `${cells.join(" | ")}\n`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|table|section|article|blockquote|pre)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

interface PdfItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/** Rebuild lines from positioned PDF text. Wide horizontal gaps become " | " so table columns stay apart. */
export function pdfItemsToText(items: PdfItem[]): string {
  const rows: { y: number; items: PdfItem[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const y = it.transform[5];
    const tol = Math.max(2, (it.height || 10) * 0.4);
    let row = rows.find((r) => Math.abs(r.y - y) <= tol);
    if (!row) rows.push((row = { y, items: [] }));
    row.items.push(it);
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((r) => {
      r.items.sort((a, b) => a.transform[4] - b.transform[4]);
      let line = "";
      let prevEnd: number | null = null;
      for (const it of r.items) {
        const x = it.transform[4];
        const fontSize = it.height || 10;
        if (prevEnd !== null) {
          const gap = x - prevEnd;
          line += gap > fontSize * 1.5 ? " | " : gap > fontSize * 0.15 && !line.endsWith(" ") ? " " : "";
        }
        line += it.str;
        prevEnd = x + it.width;
      }
      return line.trim();
    })
    .join("\n");
}

async function extractPdf(buf: Buffer): Promise<Page[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === "PasswordException") throw new ExtractError("This PDF is password-protected. Remove the password and upload again.");
    throw new ExtractError("This PDF could not be read. It may be corrupted.");
  }
  const pages: Page[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const content = await p.getTextContent();
    pages.push({ page: i, loc: `p. ${i}`, text: pdfItemsToText(content.items as PdfItem[]) });
  }
  await task.destroy();
  return pages;
}

/** Split a vision transcription that uses "=== Page N ===" markers back into pages. */
export function splitPageMarkers(text: string): Page[] {
  const parts = text.split(/^=+\s*Page\s+(\d+)\s*=+\s*$/im);
  if (parts.length < 3) return [{ page: 1, loc: "p. 1", text: text.trim() }];
  const pages: Page[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const n = Number(parts[i]);
    pages.push({ page: n, loc: `p. ${n}`, text: parts[i + 1].trim() });
  }
  return pages;
}

const TRANSCRIBE_PDF = `Transcribe every page of this scanned document exactly as written.
Start each page with a line "=== Page N ===". Render tables as Markdown tables. Keep numbers, dates and names exactly.
Do not summarise, translate or add commentary. If a page is blank, write "(blank page)".`;

const READ_IMAGE = `You are indexing this image so it can be searched later.
1. "## Text": transcribe all visible text exactly (tables as Markdown tables). Write "(no text)" if none.
2. "## Description": describe what the image shows: charts (axes, series, values, trends), diagrams, photos, handwriting, stamps, signatures.
Be factual. Do not guess unreadable text; write [illegible].`;

async function ocrImage(buf: Buffer): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, { cachePath: config.cacheDir });
  try {
    const { data } = await worker.recognize(buf);
    return data.text.trim();
  } finally {
    await worker.terminate();
  }
}

export async function extract(filePath: string, mime: string, onProgress?: (s: string) => void): Promise<Extracted> {
  const buf = await fs.promises.readFile(filePath);
  if (buf.length === 0) throw new ExtractError("The file is empty.");
  const cost = { inTok: 0, outTok: 0 };
  const track = (r: { inTok: number; outTok: number } | null) => {
    if (r) {
      cost.inTok += r.inTok;
      cost.outTok += r.outTok;
    }
  };

  if (mime === "application/pdf") {
    onProgress?.("Reading PDF text");
    const pages = await extractPdf(buf);
    const chars = pages.reduce((n, p) => n + p.text.length, 0);
    // Scanned PDF: almost no text layer. Fall back to a vision model transcription.
    if (chars < 40 * pages.length) {
      onProgress?.("Scanned PDF detected: running OCR");
      if (pages.length > 100 || buf.length > 30 * 1024 * 1024)
        throw new ExtractError("This scanned PDF is too large for OCR (max 100 pages / 30 MB). Split it and upload the parts.");
      const r = await vision("application/pdf", buf, TRANSCRIBE_PDF);
      if (!r) throw new ExtractError("This PDF has no text layer and OCR needs an AI provider key on the server.");
      track(r);
      return { pages: splitPageMarkers(r.text), method: "vision-ocr", cost };
    }
    return { pages, method: "text", cost };
  }

  if (mime.startsWith("image/")) {
    onProgress?.("Running OCR and image understanding");
    // Tesseract gives exact characters for free; the vision model adds charts, layout and handwriting.
    const [ocr, vis] = await Promise.allSettled([ocrImage(buf), vision(mime, buf, READ_IMAGE)]);
    const ocrText = ocr.status === "fulfilled" ? ocr.value : "";
    const visText = vis.status === "fulfilled" && vis.value ? vis.value.text : "";
    if (vis.status === "fulfilled") track(vis.value);
    const text = [visText, ocrText && `## OCR text (Tesseract)\n${ocrText}`].filter(Boolean).join("\n\n");
    if (!text.trim()) throw new ExtractError("No text or recognisable content was found in this image.");
    return { pages: [{ page: null, loc: "Image", text }], method: visText && ocrText ? "ocr+vision" : visText ? "vision" : "ocr", cost };
  }

  if (mime.endsWith("wordprocessingml.document")) {
    onProgress?.("Reading Word document");
    try {
      const { value } = await mammoth.convertToHtml({ buffer: buf });
      return { pages: [{ page: null, loc: "Document", text: htmlToText(value) }], method: "text", cost };
    } catch {
      throw new ExtractError("This Word document could not be read. Only .docx is supported (not legacy .doc).");
    }
  }

  if (mime.includes("spreadsheet") || mime.includes("excel") || mime === "text/csv" || mime === "text/tab-separated-values") {
    onProgress?.("Reading spreadsheet");
    const wb = XLSX.read(buf, { type: "buffer", dense: true });
    const pages = wb.SheetNames.map((name) => ({
      page: null,
      loc: wb.SheetNames.length > 1 || !mime.startsWith("text/") ? `Sheet: ${name}` : "Table",
      text: XLSX.utils.sheet_to_csv(wb.Sheets[name], { FS: " | ", blankrows: false }),
    }));
    return { pages, method: "text", cost };
  }

  // Plain-text family
  const text = buf.toString("utf8");
  if (text.includes("\u0000")) throw new ExtractError("This file looks binary, not text. Upload it in a supported format.");
  const body = mime === "text/html" ? htmlToText(text) : mime === "application/rtf" ? text.replace(/\\[a-z]+-?\d* ?|[{}]/g, "") : text;
  return { pages: [{ page: null, loc: "Document", text: body }], method: "text", cost };
}
