"use client";
import { AlertTriangle, ArrowLeft, ExternalLink, FileText } from "lucide-react";
import { Fragment, useMemo } from "react";
import type { Message, Source } from "@/lib/api";

/** Highlight the words and numbers of the passage that also appear in the answer, so the match is visible at a glance. */
function Highlighted({ text, answer }: { text: string; answer: string }) {
  const terms = useMemo(() => {
    // Words of 4+ letters, plus every number however short: figures are what users verify.
    const tokens = (answer.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.,%-]*/gu) ?? []).map((t) => t.replace(/[.,]+$/, ""));
    return new Set(tokens.filter((t) => t.length >= 4 || /\d/.test(t)));
  }, [answer]);
  const parts = text.split(/([\p{L}\p{N}][\p{L}\p{N}.,%-]*)/u);
  return (
    <>
      {parts.map((p, i) => {
        const key = p.toLowerCase().replace(/[.,]+$/, "");
        return terms.has(key) ? (
          <mark key={i} className="rounded bg-amber-100 px-0.5 text-zinc-900">
            {p}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        );
      })}
    </>
  );
}

export function SourcePanel({
  source,
  message,
  currentVersion,
  onBack,
}: {
  source: Source;
  message: Message;
  currentVersion: number | undefined;
  onBack: () => void;
}) {
  const fileUrl = `/api/documents/${source.docId}/file${source.page ? `#page=${source.page}` : ""}`;
  const others = message.sources.filter((s) => s.cited && s.n !== source.n);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-zinc-200 px-4 py-3">
        <button onClick={onBack} aria-label="Back to documents" className="rounded-lg p-1.5 hover:bg-zinc-100">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <span className="grid h-6 min-w-6 place-items-center rounded-md bg-indigo-600 px-1 text-xs font-semibold text-white">{source.n}</span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{source.docName}</p>
          <p className="text-xs text-zinc-500">
            {source.loc} · v{source.version}
          </p>
        </div>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto p-4">
        {currentVersion === undefined ? (
          <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            <AlertTriangle className="h-3.5 w-3.5" /> This document has been deleted.
          </p>
        ) : currentVersion !== source.version ? (
          <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5" /> Quoted from v{source.version}. The current version is v{currentVersion}.
          </p>
        ) : null}
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Exact passage used</p>
        <blockquote className="whitespace-pre-wrap rounded-xl border border-zinc-200 bg-white p-4 font-mono text-[12.5px] leading-relaxed text-zinc-700">
          <Highlighted text={source.text} answer={message.content} />
        </blockquote>
        {currentVersion !== undefined && (
          <a
            href={fileUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm hover:bg-zinc-50"
          >
            <ExternalLink className="h-4 w-4" /> Open original{source.page ? ` at page ${source.page}` : ""}
          </a>
        )}
        {others.length > 0 && (
          <div className="mt-6">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Other sources in this answer</p>
            <ul className="space-y-1 text-xs text-zinc-600">
              {others.map((s) => (
                <li key={s.n} className="flex items-center gap-1.5">
                  <span className="font-semibold text-indigo-600">{s.n}</span>
                  <FileText className="h-3.5 w-3.5" />
                  <span className="truncate">{s.docName}</span>
                  <span className="text-zinc-400">{s.loc}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
