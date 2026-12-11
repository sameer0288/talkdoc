"use client";
import { AlertTriangle, Check, Copy, Database, FileText, ShieldCheck, ShieldQuestion, Square, Volume2, Zap } from "lucide-react";
import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { formatCost, type Message, type Source } from "@/lib/api";
import { speak, stopSpeaking } from "@/lib/voice";

/** "[1, 2]" → markdown links the renderer turns into clickable chips. */
const linkCitations = (md: string) =>
  md.replace(/\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g, (_m, inner: string) =>
    inner
      .split(/\s*,\s*/)
      .map((n) => `[${n}](#cite-${n})`)
      .join(""),
  );

const CONF_STYLE = {
  high: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  medium: "bg-amber-50 text-amber-700 ring-amber-200",
  low: "bg-red-50 text-red-700 ring-red-200",
  none: "bg-zinc-100 text-zinc-600 ring-zinc-200",
} as const;

function ConfidenceBadge({ m }: { m: Message }) {
  const [open, setOpen] = useState(false);
  const c = m.meta?.confidence;
  if (!c) return null;
  const Icon = c.label === "high" ? ShieldCheck : c.label === "none" ? ShieldQuestion : AlertTriangle;
  const text = c.label === "none" ? "Not in your documents" : `${c.score}% estimated accuracy`;
  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${CONF_STYLE[c.label]}`}
        aria-expanded={open}
      >
        <Icon className="h-3.5 w-3.5" /> {text}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-20 mb-2 w-80 rounded-xl border border-zinc-200 bg-white p-4 text-xs text-zinc-600 shadow-xl">
          <p className="mb-2 font-semibold text-zinc-900">How this score is computed</p>
          {c.label === "none" ? (
            <p>Nothing in your documents supports an answer, so none was given. That is deliberate: no source, no answer.</p>
          ) : (
            <>
              <p>
                <b>{c.supported}</b> of <b>{c.claims}</b> statements were verified against the passages they cite (every number must appear in
                the source, and most key words must match).
              </p>
              <p className="mt-1">
                Retrieval match strength: <b>{Math.round(c.retrieval * 100)}%</b>.
              </p>
              <p className="mt-1 text-zinc-400">Score = 70% verified statements + 30% retrieval strength. Checked locally, no extra AI cost.</p>
              {c.unsupported.length > 0 && (
                <div className="mt-3">
                  <p className="font-medium text-amber-700">Double-check these statements:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {c.unsupported.map((u, i) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AnswerMessageImpl({
  m,
  onCite,
  docVersions,
}: {
  m: Message;
  onCite: (s: Source, m: Message) => void;
  docVersions: Map<string, number>;
}) {
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const cited = m.sources.filter((s) => s.cited);
  const stale = cited.some((s) => docVersions.get(s.docId) !== undefined && docVersions.get(s.docId) !== s.version);
  const removed = cited.some((s) => !docVersions.has(s.docId));

  if (m.error)
    return (
      <div className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {m.error}
      </div>
    );

  return (
    <div className="group">
      <div className={`prose-answer text-zinc-800 ${m.pending ? "caret" : ""}`}>
        {m.content ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ href, children }) => {
                const n = href?.startsWith("#cite-") ? Number(href.slice(6)) : null;
                const src = n ? m.sources.find((s) => s.n === n) : undefined;
                if (n && src)
                  return (
                    <button
                      onClick={() => onCite(src, m)}
                      title={`${src.docName} · ${src.loc}`}
                      className="mx-0.5 inline-flex h-5 min-w-5 -translate-y-0.5 items-center justify-center rounded-md bg-indigo-50 px-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-600 hover:text-white"
                    >
                      {n}
                    </button>
                  );
                return (
                  <a href={href} target="_blank" rel="noreferrer noopener" className="text-indigo-600 underline">
                    {children}
                  </a>
                );
              },
            }}
          >
            {linkCitations(m.content)}
          </ReactMarkdown>
        ) : m.pending ? (
          <span className="text-sm text-zinc-400">{m.meta?.searchedFor ? "Reading the most relevant passages…" : "Searching your documents…"}</span>
        ) : null}
      </div>

      {(stale || removed) && !m.pending && (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5" />
          {removed ? "A source of this answer was deleted." : "Based on an older version of a document. Ask again for an up-to-date answer."}
        </p>
      )}

      {cited.length > 0 && !m.pending && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {cited.map((s) => (
            <button
              key={s.n}
              onClick={() => onCite(s, m)}
              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-600 hover:border-indigo-300 hover:text-indigo-700"
            >
              <span className="font-semibold text-indigo-600">{s.n}</span>
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate max-w-48">{s.docName}</span>
              <span className="text-zinc-400">{s.loc}</span>
            </button>
          ))}
        </div>
      )}

      {!m.pending && m.meta && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          <ConfidenceBadge m={m} />
          {m.meta.modelLabel && (
            <span className="inline-flex items-center gap-1" title={m.meta.route}>
              <Zap className="h-3.5 w-3.5" />
              {m.meta.modelLabel}
            </span>
          )}
          {m.meta.cached ? (
            <span className="inline-flex items-center gap-1 text-emerald-700" title="Same question over the same document versions: served from cache">
              <Database className="h-3.5 w-3.5" /> cached · $0
            </span>
          ) : (
            m.meta.model && <span title={`${m.meta.inTok} in / ${m.meta.outTok} out tokens`}>{formatCost(m.meta.cost)}</span>
          )}
          {!m.meta.model && !m.meta.removed && <span className="text-emerald-700">no AI call · $0</span>}
          {m.meta.ms !== undefined && <span>{(m.meta.ms / 1000).toFixed(1)}s</span>}
          <span className="ml-auto flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
            <button
              aria-label={speaking ? "Stop reading" : "Read aloud"}
              onClick={() => {
                if (speaking) {
                  stopSpeaking();
                  setSpeaking(false);
                } else {
                  setSpeaking(true);
                  speak(m.content, () => setSpeaking(false));
                }
              }}
              className="rounded-md p-1.5 hover:bg-zinc-100"
            >
              {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <button
              aria-label="Copy answer"
              onClick={() => {
                navigator.clipboard.writeText(m.content);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="rounded-md p-1.5 hover:bg-zinc-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

export const AnswerMessage = memo(AnswerMessageImpl);
