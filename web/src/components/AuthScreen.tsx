"use client";
import { FileSearch, Loader2, Lock, Mic, Quote, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { post, type User } from "@/lib/api";

const FEATURES = [
  { icon: Quote, title: "Every answer cited", text: "Click any [1] to see the exact passage and page it came from." },
  { icon: ShieldCheck, title: "Checked before you trust it", text: "Each claim is verified against its source and scored. No source, no answer." },
  { icon: FileSearch, title: "Messy files welcome", text: "Long PDFs with tables, scans, photos, Word, Excel. OCR included." },
  { icon: Lock, title: "Private and deletable", text: "Your documents are only visible to you. Delete means deleted." },
  { icon: Mic, title: "Talk to it", text: "Ask by voice and hear the answer read back." },
];

export function AuthScreen({ onAuthed }: { onAuthed: (u: User) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onAuthed(await post<User>(`/auth/${mode}`, { email, password }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-full grid lg:grid-cols-[1.1fr_1fr]">
      <section className="hidden lg:flex flex-col justify-between bg-zinc-950 text-zinc-100 p-12 relative overflow-hidden">
        <div className="absolute -top-32 -left-32 h-96 w-96 rounded-full bg-indigo-600/30 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-fuchsia-600/20 blur-3xl" />
        <div className="relative flex items-center gap-2 text-lg font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-500">T</span> TalkDoc
        </div>
        <div className="relative max-w-lg">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">
            Answers from your documents.
            <span className="block text-indigo-300">With the receipts.</span>
          </h1>
          <p className="mt-4 text-zinc-400">
            A wrong answer is worse than no answer. TalkDoc only answers from what your files actually say, and shows you where.
          </p>
          <ul className="mt-10 space-y-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-4">
                <f.icon className="mt-0.5 h-5 w-5 shrink-0 text-indigo-300" />
                <div>
                  <p className="font-medium">{f.title}</p>
                  <p className="text-sm text-zinc-400">{f.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-zinc-500">Claude and Gemini, switchable per question.</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div className="lg:hidden flex items-center gap-2 text-lg font-semibold mb-6">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-white">T</span> TalkDoc
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
            <p className="mt-1 text-sm text-zinc-500">
              {mode === "signup" ? "Start chatting with your documents in a minute." : "Sign in to your documents."}
            </p>
          </div>
          <label className="block">
            <span className="text-sm font-medium">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Password</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
            />
            {mode === "signup" && <span className="mt-1 block text-xs text-zinc-500">At least 8 characters.</span>}
          </label>
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signup" ? "Create account" : "Sign in"}
          </button>
          <p className="text-center text-sm text-zinc-500">
            {mode === "signup" ? "Already have an account?" : "New here?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signup" ? "login" : "signup");
                setError(null);
              }}
              className="font-medium text-indigo-600 hover:underline"
            >
              {mode === "signup" ? "Sign in" : "Create an account"}
            </button>
          </p>
        </form>
      </section>
    </main>
  );
}
