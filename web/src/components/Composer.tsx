"use client";
import { ArrowUp, AudioLines, ChevronDown, Mic, MicOff, Sparkles, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ModelOption } from "@/lib/api";
import { useDictation } from "@/lib/voice";

const TIER_HINT = { fast: "fastest, cheapest", balanced: "balanced", best: "most capable" } as const;

function ModelPicker({ models, value, onChange }: { models: ModelOption[]; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const current = models.find((m) => m.id === value);
  const groups = (["anthropic", "gemini"] as const).map((p) => ({ p, items: models.filter((m) => m.provider === p) })).filter((g) => g.items.length);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
        {current ? current.label : "Auto"}
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div role="listbox" className="absolute bottom-full left-0 z-30 mb-2 w-72 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl">
          <Option
            active={value === "auto"}
            onClick={() => {
              onChange("auto");
              setOpen(false);
            }}
            title="Auto (recommended)"
            hint="Cheap model for lookups, stronger model when the question needs reasoning"
          />
          {groups.map((g) => (
            <div key={g.p}>
              <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                {g.p === "anthropic" ? "Claude" : "Gemini"}
              </p>
              {g.items.map((m) => (
                <Option
                  key={m.id}
                  active={value === m.id}
                  onClick={() => {
                    onChange(m.id);
                    setOpen(false);
                  }}
                  title={m.label}
                  hint={`${TIER_HINT[m.tier]} · $${m.inPrice}/$${m.outPrice} per 1M tokens`}
                />
              ))}
            </div>
          ))}
          {!models.length && <p className="px-2.5 py-2 text-xs text-red-600">No AI provider configured on the server.</p>}
        </div>
      )}
    </div>
  );
}

function Option({ active, onClick, title, hint }: { active: boolean; onClick: () => void; title: string; hint: string }) {
  return (
    <button
      role="option"
      aria-selected={active}
      onClick={onClick}
      className={`block w-full rounded-lg px-2.5 py-2 text-left ${active ? "bg-indigo-50" : "hover:bg-zinc-50"}`}
    >
      <span className={`block text-sm ${active ? "font-semibold text-indigo-700" : "text-zinc-800"}`}>{title}</span>
      <span className="block text-[11px] text-zinc-500">{hint}</span>
    </button>
  );
}

export function Composer({
  onSend,
  onStop,
  busy,
  models,
  model,
  onModel,
  voiceMode,
  onVoiceMode,
  scopeLabel,
  listenSignal,
}: {
  onSend: (q: string) => void;
  onStop: () => void;
  busy: boolean;
  models: ModelOption[];
  model: string;
  onModel: (m: string) => void;
  voiceMode: boolean;
  onVoiceMode: (v: boolean) => void;
  scopeLabel: string;
  /** increments when the app wants the mic re-opened (hands-free voice mode) */
  listenSignal: number;
}) {
  const [text, setText] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation((t) => {
    if (voiceMode) onSend(t);
    else setText((prev) => (prev ? `${prev} ${t}` : t));
  });

  useEffect(() => {
    if (listenSignal > 0 && voiceMode && dictation.supported) dictation.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listenSignal]);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = () => {
    const q = text.trim();
    if (!q || busy) return;
    onSend(q);
    setText("");
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-5">
      {(dictation.listening || dictation.error) && (
        <div className="mb-2 flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-lg">
          {dictation.listening ? (
            <>
              <AudioLines className="h-4 w-4 animate-pulse" />
              <span className="flex-1 truncate">{dictation.interim || "Listening… ask your question"}</span>
              <button onClick={dictation.stop} className="rounded-md bg-white/20 px-2 py-0.5 text-xs">
                Done
              </button>
            </>
          ) : (
            <span>{dictation.error}</span>
          )}
        </div>
      )}
      <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-50">
        <textarea
          ref={ta}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask anything about your documents…"
          aria-label="Your question"
          maxLength={4000}
          className="block w-full resize-none bg-transparent px-4 pt-3.5 text-[15px] outline-none placeholder:text-zinc-400"
        />
        <div className="flex items-center gap-1 px-2 pb-2 pt-1">
          <ModelPicker models={models} value={model} onChange={onModel} />
          <span className="hidden truncate text-xs text-zinc-400 sm:inline">· {scopeLabel}</span>
          <div className="ml-auto flex items-center gap-1">
            {dictation.supported && (
              <>
                <button
                  type="button"
                  onClick={() => onVoiceMode(!voiceMode)}
                  title="Hands-free voice mode: speak, hear the answer, speak again"
                  className={`hidden rounded-lg px-2 py-1.5 text-xs font-medium sm:inline-flex ${
                    voiceMode ? "bg-indigo-600 text-white" : "text-zinc-500 hover:bg-zinc-100"
                  }`}
                >
                  Voice mode {voiceMode ? "on" : "off"}
                </button>
                <button
                  type="button"
                  onClick={dictation.listening ? dictation.stop : dictation.start}
                  aria-label={dictation.listening ? "Stop listening" : "Ask by voice"}
                  className={`grid h-9 w-9 place-items-center rounded-xl ${
                    dictation.listening ? "bg-red-500 text-white" : "text-zinc-500 hover:bg-zinc-100"
                  }`}
                >
                  {dictation.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              </>
            )}
            {busy ? (
              <button onClick={onStop} aria-label="Stop" className="grid h-9 w-9 place-items-center rounded-xl bg-zinc-900 text-white">
                <Square className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={!text.trim()}
                aria-label="Send"
                className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:bg-zinc-200 disabled:text-zinc-400"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-zinc-400">Answers come only from your documents. Check the cited passages before acting on them.</p>
    </div>
  );
}
