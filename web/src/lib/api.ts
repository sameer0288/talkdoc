export interface User {
  id: string;
  email: string;
}

export interface Doc {
  id: string;
  name: string;
  mime: string;
  size: number;
  version: number;
  status: "processing" | "ready" | "failed";
  progress: string | null;
  error: string | null;
  pages: number | null;
  chunks: number | null;
  method: string | null;
  summary: string | null;
  questions: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Source {
  n: number;
  docId: string;
  docName: string;
  version: number;
  page: number | null;
  loc: string;
  text: string;
  cited: boolean;
}

export interface Confidence {
  score: number;
  label: "high" | "medium" | "low" | "none";
  claims: number;
  supported: number;
  retrieval: number;
  unsupported: string[];
}

export interface AnswerMeta {
  model?: string;
  modelLabel?: string;
  route?: string;
  cost: number;
  inTok: number;
  outTok: number;
  cached?: boolean;
  confidence?: Confidence;
  searchedFor?: string;
  ms?: number;
  removed?: number;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
  meta: AnswerMeta | null;
  pending?: boolean;
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
}

export interface ModelOption {
  id: string;
  label: string;
  provider: "anthropic" | "gemini";
  tier: "fast" | "balanced" | "best";
  inPrice: number;
  outPrice: number;
}

export interface UploadResult {
  name: string;
  outcome: "created" | "new_version" | "unchanged" | "rejected";
  error?: string;
  document?: Doc;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: isForm || !init?.body ? init?.headers : { "Content-Type": "application/json", ...init?.headers },
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  return data as T;
}

export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export interface StreamHandlers {
  onConversation?: (id: string) => void;
  onMeta?: (m: { model: string; modelLabel: string; route: string; sources: Source[]; searchedFor: string }) => void;
  onDelta?: (t: string) => void;
  onDone?: (d: { messageId: string; content: string; sources: Source[]; meta: AnswerMeta }) => void;
  onError?: (e: string) => void;
}

/** POST /api/chat and parse the server-sent events from the response body. */
export async function askStream(
  body: { question: string; conversationId?: string; model: string; docIds?: string[] },
  h: StreamHandlers,
  signal: AbortSignal,
) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = raw.match(/^event: (.*)$/m)?.[1];
      const data = raw.match(/^data: (.*)$/m)?.[1];
      if (!event || !data) continue;
      const d = JSON.parse(data);
      if (event === "conversation") h.onConversation?.(d.conversationId);
      else if (event === "meta") h.onMeta?.(d);
      else if (event === "delta") h.onDelta?.(d.t);
      else if (event === "done") h.onDone?.(d);
      else if (event === "error") h.onError?.(d.error);
    }
  }
}

export const formatCost = (usd: number) => (usd === 0 ? "$0" : usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`);
export const formatSize = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);
