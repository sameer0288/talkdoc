"use client";
import { FileStack, LogOut, Menu, MessageSquarePlus, PiggyBank, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  askStream,
  formatCost,
  post,
  type Conversation,
  type Doc,
  type Message,
  type ModelOption,
  type Source,
  type UploadResult,
  type User,
} from "@/lib/api";
import { speak } from "@/lib/voice";
import { AnswerMessage } from "./AnswerMessage";
import { Composer } from "./Composer";
import { DocsPanel, Dropzone } from "./DocsPanel";
import { SourcePanel } from "./SourcePanel";

interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
}

export function Workspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docsLoaded, setDocsLoaded] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [model, setModel] = useState("auto");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState({ cost: 0, answers: 0, free: 0 });
  const [source, setSource] = useState<{ s: Source; m: Message } | null>(null);
  const [voiceMode, setVoiceMode] = useState(false);
  const [listenSignal, setListenSignal] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [drawer, setDrawer] = useState<"none" | "nav" | "docs">("none");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const loadDocs = useCallback(async () => {
    try {
      setDocs(await api<Doc[]>("/documents"));
      setDocsLoaded(true);
    } catch {
      /* transient; next poll retries */
    }
  }, []);
  const loadConversations = useCallback(async () => setConversations(await api<Conversation[]>("/conversations")), []);
  const loadUsage = useCallback(async () => setUsage(await api("/usage")), []);

  useEffect(() => {
    loadDocs();
    loadConversations();
    loadUsage();
    api<ModelOption[]>("/models").then(setModels);
    setModel(localStorage.getItem("td_model") ?? "auto");
  }, [loadDocs, loadConversations, loadUsage]);

  // Poll only while something is processing.
  const processing = docs.some((d) => d.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(loadDocs, 2000);
    return () => clearInterval(t);
  }, [processing, loadDocs]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const docVersions = useMemo(() => new Map(docs.map((d) => [d.id, d.version])), [docs]);
  const readyDocs = docs.filter((d) => d.status === "ready");
  const scopeIds = [...selected].filter((id) => docVersions.has(id));
  const scopeLabel = scopeIds.length ? `${scopeIds.length} selected document${scopeIds.length > 1 ? "s" : ""}` : `all ${readyDocs.length} documents`;

  async function upload(files: File[], replaceDoc?: Doc) {
    const big = files.filter((f) => f.size > 50 * 1024 * 1024);
    if (big.length) toast(`${big.map((f) => f.name).join(", ")}: larger than 50 MB`, "error");
    const ok = files.filter((f) => f.size <= 50 * 1024 * 1024);
    if (!ok.length) return;
    const fd = new FormData();
    try {
      let results: UploadResult[];
      if (replaceDoc) {
        fd.append("file", ok[0]);
        results = [await api<UploadResult>(`/documents/${replaceDoc.id}/version`, { method: "POST", body: fd })];
      } else {
        ok.forEach((f) => fd.append("files", f));
        results = await api<UploadResult[]>("/documents", { method: "POST", body: fd });
      }
      for (const r of results) {
        if (r.outcome === "rejected") toast(`${r.name}: ${r.error}`, "error");
        else if (r.outcome === "unchanged") toast(`${r.name} is already up to date.`);
        else if (r.outcome === "new_version")
          toast(`${r.name} updated to v${r.document?.version}. Answers now use only the new version.`);
      }
      loadDocs();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeDoc(d: Doc) {
    try {
      await api(`/documents/${d.id}`, { method: "DELETE" });
      setSelected((s) => {
        const n = new Set(s);
        n.delete(d.id);
        return n;
      });
      if (source?.s.docId === d.id) setSource(null);
      toast(`${d.name} deleted, along with its index and the answers built from it.`);
      loadDocs();
      if (conversationId) openConversation(conversationId);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function openConversation(id: string) {
    abortRef.current?.abort();
    setConversationId(id);
    setSource(null);
    setDrawer("none");
    try {
      setMessages(await api<Message[]>(`/conversations/${id}`));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  function newChat() {
    abortRef.current?.abort();
    setConversationId(undefined);
    setMessages([]);
    setSource(null);
    setDrawer("none");
  }

  async function deleteConversation(id: string) {
    await api(`/conversations/${id}`, { method: "DELETE" });
    if (id === conversationId) newChat();
    loadConversations();
  }

  async function ask(question: string) {
    if (busy) return;
    setDrawer("none");
    const pendingId = `p${Date.now()}`;
    setMessages((m) => [
      ...m,
      { id: `u${Date.now()}`, role: "user", content: question, sources: [], meta: null },
      { id: pendingId, role: "assistant", content: "", sources: [], meta: null, pending: true },
    ]);
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const patch = (fn: (m: Message) => Message) => setMessages((all) => all.map((m) => (m.id === pendingId ? fn(m) : m)));
    let finalText = "";
    try {
      await askStream(
        { question, conversationId, model, docIds: scopeIds.length ? scopeIds : undefined },
        {
          onConversation: (id) => setConversationId(id),
          onMeta: (meta) => patch((m) => ({ ...m, sources: meta.sources, meta: { cost: 0, inTok: 0, outTok: 0, ...meta } })),
          onDelta: (t) => patch((m) => ({ ...m, content: m.content + t })),
          onDone: (d) => {
            finalText = d.content;
            patch(() => ({ id: d.messageId, role: "assistant", content: d.content, sources: d.sources, meta: d.meta }));
          },
          onError: (e) => patch((m) => ({ ...m, pending: false, error: e })),
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) patch((m) => ({ ...m, pending: false, error: (e as Error).message }));
    } finally {
      patch((m) => ({ ...m, pending: false, content: m.content || (ctrl.signal.aborted ? "_Stopped._" : m.content) }));
      setBusy(false);
      loadConversations();
      loadUsage();
      if (voiceMode && finalText) speak(finalText, () => setListenSignal((n) => n + 1));
    }
  }

  const docsPanel = source ? (
    <SourcePanel source={source.s} message={source.m} currentVersion={docVersions.get(source.s.docId)} onBack={() => setSource(null)} />
  ) : (
    <DocsPanel
      docs={docs}
      selected={selected}
      onToggle={(id) =>
        setSelected((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        })
      }
      onClearSelection={() => setSelected(new Set())}
      onUpload={(f) => upload(f)}
      onDelete={removeDoc}
      onRetry={async (d) => {
        await post(`/documents/${d.id}/retry`);
        loadDocs();
      }}
      onReplace={(d, f) => upload([f], d)}
      onAsk={ask}
    />
  );

  const nav = (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-300">
      <div className="flex items-center gap-2 px-4 py-4 text-white">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-500 text-sm font-semibold">T</span>
        <span className="font-semibold">TalkDoc</span>
        <button className="ml-auto rounded-lg p-1 lg:hidden" onClick={() => setDrawer("none")} aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="px-3">
        <button
          onClick={newChat}
          className="flex w-full items-center gap-2 rounded-lg border border-zinc-800 px-3 py-2 text-sm text-white hover:bg-zinc-900"
        >
          <MessageSquarePlus className="h-4 w-4" /> New chat
        </button>
      </div>
      <p className="px-4 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">History</p>
      <ul className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-2">
        {conversations.map((c) => (
          <li key={c.id} className="group flex items-center">
            <button
              onClick={() => openConversation(c.id)}
              className={`min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 text-left text-sm ${
                c.id === conversationId ? "bg-zinc-800 text-white" : "hover:bg-zinc-900"
              }`}
            >
              {c.title}
            </button>
            <button
              onClick={() => deleteConversation(c.id)}
              aria-label={`Delete conversation ${c.title}`}
              className="rounded-md p-1.5 text-zinc-500 opacity-0 hover:text-red-400 group-hover:opacity-100 focus:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {!conversations.length && <li className="px-2.5 py-2 text-xs text-zinc-500">No conversations yet.</li>}
      </ul>
      <div className="m-3 rounded-xl bg-zinc-900 p-3 text-xs">
        <p className="flex items-center gap-1.5 font-medium text-zinc-200">
          <PiggyBank className="h-4 w-4 text-emerald-400" /> AI spend {formatCost(usage.cost)}
        </p>
        <p className="mt-1 text-zinc-500">
          {usage.answers} answers · {usage.free} answered at $0 (cache or no-match short-circuit)
        </p>
      </div>
      <div className="flex items-center gap-2 border-t border-zinc-800 px-4 py-3 text-sm">
        <span className="min-w-0 flex-1 truncate" title={user.email}>
          {user.email}
        </span>
        <button onClick={onLogout} aria-label="Sign out" className="rounded-lg p-1.5 hover:bg-zinc-800">
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  const suggestions = readyDocs.flatMap((d) => d.questions.slice(0, 2)).slice(0, 4);

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden w-64 shrink-0 lg:block">{nav}</aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-zinc-200 bg-white/70 px-3 py-2.5 backdrop-blur lg:hidden">
          <button onClick={() => setDrawer("nav")} aria-label="Open menu" className="rounded-lg p-2 hover:bg-zinc-100">
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-semibold">TalkDoc</span>
          <button
            onClick={() => setDrawer("docs")}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-sm"
          >
            <FileStack className="h-4 w-4" /> Docs
            {processing && <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" />}
          </button>
        </header>

        <div className="scrollbar-thin flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col justify-center px-6 py-10">
              <h1 className="text-3xl font-semibold tracking-tight">
                {docs.length ? "What do you want to know?" : "Start by adding a document"}
              </h1>
              <p className="mt-2 text-zinc-500">
                {docs.length
                  ? `Ask across ${scopeLabel}. Every answer cites the exact passage, and is checked against it.`
                  : "Contracts, policies, manuals, reports, scans or photos. Your files stay private to you."}
              </p>
              {docsLoaded && !docs.length && (
                <div className="mt-8">
                  <Dropzone onFiles={(f) => upload(f)} />
                </div>
              )}
              {suggestions.length > 0 && (
                <div className="mt-8 grid gap-2 sm:grid-cols-2">
                  {suggestions.map((q) => (
                    <button
                      key={q}
                      onClick={() => ask(q)}
                      className="rounded-xl border border-zinc-200 bg-white p-3 text-left text-sm text-zinc-700 shadow-sm hover:border-indigo-300 hover:text-indigo-700"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
              {processing && (
                <p className="mt-6 text-sm text-indigo-600">Processing your documents… you can ask as soon as they are ready.</p>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex justify-end">
                    <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-indigo-600 px-4 py-2.5 text-[15px] text-white">
                      {m.content}
                    </p>
                  </div>
                ) : (
                  <AnswerMessage
                    key={m.id}
                    m={m}
                    docVersions={docVersions}
                    onCite={(s, msg) => {
                      setSource({ s, m: msg });
                      setDrawer("docs");
                    }}
                  />
                ),
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        <Composer
          onSend={ask}
          onStop={() => abortRef.current?.abort()}
          busy={busy}
          models={models}
          model={model}
          onModel={(m) => {
            setModel(m);
            localStorage.setItem("td_model", m);
          }}
          voiceMode={voiceMode}
          onVoiceMode={(v) => {
            setVoiceMode(v);
            if (v) setListenSignal((n) => n + 1);
          }}
          scopeLabel={`asking ${scopeLabel}`}
          listenSignal={listenSignal}
        />
      </main>

      <aside className="hidden w-[380px] shrink-0 border-l border-zinc-200 bg-zinc-50 xl:block">{docsPanel}</aside>

      {/* Mobile / tablet drawers */}
      {drawer !== "none" && (
        <div className="fixed inset-0 z-40 xl:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer("none")} />
          {drawer === "nav" ? (
            <div className="absolute inset-y-0 left-0 w-72 lg:hidden">{nav}</div>
          ) : (
            <div className="absolute inset-y-0 right-0 w-full max-w-[400px] bg-zinc-50 shadow-2xl">
              <button
                onClick={() => setDrawer("none")}
                aria-label="Close panel"
                className="absolute right-3 top-3 z-10 rounded-lg bg-white p-1.5 shadow"
              >
                <X className="h-4 w-4" />
              </button>
              {docsPanel}
            </div>
          )}
        </div>
      )}

      {/* Tablet: docs button when right panel hidden but sidebar shown */}
      <button
        onClick={() => setDrawer("docs")}
        className="fixed right-4 top-4 z-30 hidden items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm shadow-sm lg:inline-flex xl:hidden"
      >
        <FileStack className="h-4 w-4" /> Documents ({docs.length})
      </button>

      <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-xl px-4 py-3 text-sm shadow-lg ${t.tone === "error" ? "bg-red-600 text-white" : "bg-zinc-900 text-white"}`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
