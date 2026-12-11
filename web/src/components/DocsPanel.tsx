"use client";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileImage,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  RotateCcw,
  ScanText,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { formatSize, type Doc } from "@/lib/api";

export const ACCEPT =
  ".pdf,.docx,.xlsx,.xls,.ods,.csv,.tsv,.txt,.md,.json,.html,.htm,.xml,.rtf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tif,.tiff";

function DocIcon({ mime }: { mime: string }) {
  const cls = "mt-0.5 h-5 w-5 shrink-0 text-zinc-400";
  if (mime.startsWith("image/")) return <FileImage className={cls} />;
  if (/sheet|excel|csv|tab-sep/.test(mime)) return <FileSpreadsheet className={cls} />;
  return <FileText className={cls} />;
}

const METHOD_LABEL: Record<string, string> = {
  "vision-ocr": "Scanned · OCR",
  ocr: "OCR",
  vision: "Image AI",
  "ocr+vision": "OCR + Image AI",
};

export function Dropzone({ onFiles, compact }: { onFiles: (f: File[]) => void; compact?: boolean }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
      }}
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition ${
        over ? "border-indigo-500 bg-indigo-50" : "border-zinc-300 bg-white hover:border-indigo-400 hover:bg-indigo-50/40"
      } ${compact ? "gap-1 px-4 py-4" : "gap-2 px-6 py-10"}`}
    >
      <UploadCloud className={`${compact ? "h-6 w-6" : "h-9 w-9"} text-indigo-500`} />
      <p className="text-sm font-medium text-zinc-800">Drop files or click to upload</p>
      <p className="text-xs text-zinc-500">PDF, Word, Excel, CSV, text, images and scans · up to 50 MB</p>
      <p className="text-[11px] text-zinc-400">Same file name again = new version (old one is replaced)</p>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function DocItem({
  d,
  selected,
  onToggle,
  onDelete,
  onRetry,
  onReplace,
  onAsk,
}: {
  d: Doc;
  selected: boolean;
  onToggle: () => void;
  onDelete: () => void;
  onRetry: () => void;
  onReplace: (f: File) => void;
  onAsk: (q: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const replace = useRef<HTMLInputElement>(null);

  return (
    <li className={`rounded-xl border bg-white transition ${selected ? "border-indigo-300 ring-2 ring-indigo-100" : "border-zinc-200"}`}>
      <div className="flex items-start gap-3 p-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          disabled={d.status !== "ready"}
          aria-label={`Limit questions to ${d.name}`}
          className="mt-1 h-4 w-4 accent-indigo-600"
        />
        <DocIcon mime={d.mime} />
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          <p className="truncate text-sm font-medium text-zinc-900" title={d.name}>
            {d.name}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
            {d.status === "processing" && (
              <span className="inline-flex items-center gap-1 text-indigo-600">
                <Loader2 className="h-3 w-3 animate-spin" /> {d.progress ?? "Processing"}
              </span>
            )}
            {d.status === "ready" && (
              <span className="inline-flex items-center gap-1 text-emerald-600">
                <CheckCircle2 className="h-3 w-3" /> Ready
              </span>
            )}
            {d.status === "failed" && (
              <span className="inline-flex items-center gap-1 text-red-600">
                <AlertCircle className="h-3 w-3" /> Failed
              </span>
            )}
            <span>{formatSize(d.size)}</span>
            {d.pages ? <span>{d.pages} pages</span> : null}
            {d.version > 1 && <span className="rounded bg-violet-50 px-1.5 text-violet-700">v{d.version}</span>}
            {d.method && METHOD_LABEL[d.method] && (
              <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 text-sky-700">
                <ScanText className="h-3 w-3" />
                {METHOD_LABEL[d.method]}
              </span>
            )}
          </p>
        </button>
        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-zinc-400 transition ${open ? "rotate-180" : ""}`} />
      </div>

      {d.status === "failed" && d.error && <p className="mx-3 mb-3 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{d.error}</p>}

      {open && (
        <div className="border-t border-zinc-100 px-3 pb-3 pt-2">
          {d.summary ? (
            <div className="prose-answer text-xs text-zinc-600 [&_li]:my-0.5">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">What&apos;s inside</p>
              <ReactMarkdown>{d.summary}</ReactMarkdown>
            </div>
          ) : d.status === "ready" ? (
            <p className="text-xs text-zinc-400">No summary available.</p>
          ) : null}
          {d.questions.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              {d.questions.map((q) => (
                <button
                  key={q}
                  onClick={() => onAsk(q)}
                  className="rounded-lg bg-zinc-50 px-2.5 py-1.5 text-left text-xs text-zinc-700 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
            <a
              href={`/api/documents/${d.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 hover:bg-zinc-50"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open
            </a>
            <button onClick={() => replace.current?.click()} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 hover:bg-zinc-50">
              <History className="h-3.5 w-3.5" /> Upload new version
            </button>
            {d.status === "failed" && (
              <button onClick={onRetry} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 hover:bg-zinc-50">
                <RotateCcw className="h-3.5 w-3.5" /> Retry
              </button>
            )}
            {confirm ? (
              <span className="inline-flex items-center gap-1">
                <button onClick={onDelete} className="rounded-lg bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-500">
                  Delete forever
                </button>
                <button onClick={() => setConfirm(false)} className="rounded-lg px-2 py-1 hover:bg-zinc-100">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                onClick={() => setConfirm(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            )}
          </div>
          {confirm && (
            <p className="mt-2 text-[11px] text-zinc-500">
              Removes the file, its index, and any answers built from it. This cannot be undone.
            </p>
          )}
          <input
            ref={replace}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onReplace(f);
              e.target.value = "";
            }}
          />
        </div>
      )}
    </li>
  );
}

export function DocsPanel(props: {
  docs: Doc[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onClearSelection: () => void;
  onUpload: (f: File[]) => void;
  onDelete: (d: Doc) => void;
  onRetry: (d: Doc) => void;
  onReplace: (d: Doc, f: File) => void;
  onAsk: (q: string) => void;
}) {
  const { docs, selected } = props;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-4 pr-14 xl:pr-4">
        <h2 className="text-sm font-semibold text-zinc-900">Documents</h2>
        <span className="text-xs text-zinc-500">{docs.length} total</span>
      </div>
      <div className="px-4">
        <Dropzone onFiles={props.onUpload} compact />
      </div>
      {docs.length > 0 && (
        <div className="flex items-center justify-between px-4 pb-1 pt-3 text-xs text-zinc-500">
          <span>{selected.size ? `Asking ${selected.size} selected` : "Asking all ready documents"}</span>
          {selected.size > 0 && (
            <button onClick={props.onClearSelection} className="text-indigo-600 hover:underline">
              Use all
            </button>
          )}
        </div>
      )}
      <ul className="scrollbar-thin flex-1 space-y-2 overflow-y-auto px-4 pb-4 pt-1">
        {docs.map((d) => (
          <DocItem
            key={d.id}
            d={d}
            selected={selected.has(d.id)}
            onToggle={() => props.onToggle(d.id)}
            onDelete={() => props.onDelete(d)}
            onRetry={() => props.onRetry(d)}
            onReplace={(f) => props.onReplace(d, f)}
            onAsk={props.onAsk}
          />
        ))}
      </ul>
    </div>
  );
}
