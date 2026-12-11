import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { availableModels, config, disableProvider, type ModelInfo, type Provider } from "./config.js";

// baseURL pinned so a stray ANTHROPIC_BASE_URL in the shell can't reroute private documents.
const anthropic = () => new Anthropic({ apiKey: config.anthropicKey, baseURL: "https://api.anthropic.com" });
const gemini = () => new GoogleGenAI({ apiKey: config.geminiKey });

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface LlmResult {
  text: string;
  inTok: number;
  outTok: number;
}

/** The cheapest configured model, used for background work (summaries, query rewrites, vision OCR). */
export function utilityModel(): ModelInfo | undefined {
  return availableModels()
    .filter((m) => m.tier === "fast")
    .sort((a, b) => a.inPrice - b.inPrice)[0];
}

const EFFORT = { fast: "low", balanced: "medium", best: "medium" } as const;

export async function streamChat(opts: {
  model: ModelInfo;
  system: string;
  messages: ChatTurn[];
  maxTokens?: number;
  onText?: (t: string) => void;
  signal?: AbortSignal;
}): Promise<LlmResult> {
  const { model, system, messages, onText, signal } = opts;
  const maxTokens = opts.maxTokens ?? 16000;

  if (model.provider === "anthropic") {
    // Opus/Sonnet 5.5 can decline on safety classifiers; "default" fallbacks re-route server-side.
    const withFallback = model.id === "claude-opus-5-5" || model.id === "claude-sonnet-5-5";
    const stream = anthropic().beta.messages.stream(
      {
        model: model.id,
        max_tokens: maxTokens,
        system,
        messages,
        output_config: { effort: EFFORT[model.tier] },
        ...(withFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      },
      { signal },
    );
    let text = "";
    stream.on("text", (t) => {
      text += t;
      onText?.(t);
    });
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal" && !text) {
      text = "The model declined to answer this request.";
      onText?.(text);
    }
    return { text, inTok: final.usage.input_tokens, outTok: final.usage.output_tokens };
  }

  const stream = await gemini().models.generateContentStream({
    model: model.id,
    contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    config: { systemInstruction: system, maxOutputTokens: maxTokens, abortSignal: signal },
  });
  let text = "";
  let inTok = 0;
  let outTok = 0;
  for await (const chunk of stream) {
    const t = chunk.text ?? "";
    if (t) {
      text += t;
      onText?.(t);
    }
    inTok = chunk.usageMetadata?.promptTokenCount ?? inTok;
    outTok = (chunk.usageMetadata?.candidatesTokenCount ?? 0) + (chunk.usageMetadata?.thoughtsTokenCount ?? 0) || outTok;
  }
  return { text, inTok, outTok };
}

/** One-shot cheap call for background tasks. Returns null when no provider is configured. */
export async function complete(system: string, prompt: string, maxTokens = 2000): Promise<LlmResult | null> {
  const model = utilityModel();
  if (!model) return null;
  return streamChat({ model, system, messages: [{ role: "user", content: prompt }], maxTokens });
}

const CLAUDE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
type ClaudeImageType = (typeof CLAUDE_IMAGE_TYPES)[number];

/** Send an image or PDF to a vision model. Returns null if no provider or unsupported type. */
export async function vision(mime: string, data: Buffer, prompt: string): Promise<LlmResult | null> {
  const model = utilityModel();
  if (!model) return null;
  const b64 = data.toString("base64");

  if (model.provider === "anthropic") {
    let block: Anthropic.ContentBlockParam;
    if (mime === "application/pdf") {
      block = { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } };
    } else if ((CLAUDE_IMAGE_TYPES as readonly string[]).includes(mime)) {
      block = { type: "image", source: { type: "base64", media_type: mime as ClaudeImageType, data: b64 } };
    } else return null;
    const final = await anthropic()
      .messages.stream({
        model: model.id,
        max_tokens: 32000,
        messages: [{ role: "user", content: [block, { type: "text", text: prompt }] }],
      })
      .finalMessage();
    const text = final.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return { text, inTok: final.usage.input_tokens, outTok: final.usage.output_tokens };
  }

  const res = await gemini().models.generateContent({
    model: model.id,
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime, data: b64 } }, { text: prompt }] }],
  });
  return {
    text: res.text ?? "",
    inTok: res.usageMetadata?.promptTokenCount ?? 0,
    outTok: res.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

/** Turn provider errors into something a user can act on, without leaking internals. */
export function friendlyLlmError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The AI provider rejected the API key. Check server configuration.";
  if (e instanceof Anthropic.RateLimitError) return "The AI provider is rate limiting us. Try again in a moment.";
  if (e instanceof Anthropic.APIError) return `The AI provider returned an error (${e.status ?? "network"}). Try again or switch model.`;
  const msg = e instanceof Error ? e.message : String(e);
  if (/abort/i.test(msg)) return "Stopped.";
  if (/api key|permission|401|403/i.test(msg)) return "The AI provider rejected the API key. Check server configuration.";
  if (/429|quota|rate/i.test(msg)) return "The AI provider is rate limiting us. Try again in a moment.";
  return "The AI provider failed to answer. Try again or switch model.";
}

const isAuthError = (e: unknown) =>
  e instanceof Anthropic.AuthenticationError ||
  e instanceof Anthropic.PermissionDeniedError ||
  /API key not valid|API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED/i.test(e instanceof Error ? e.message : "");

/** One tiny request per configured provider at boot. A rejected key is switched off instead of failing every question. */
export async function verifyProviders(log: (m: string) => void = console.log) {
  for (const provider of ["anthropic", "gemini"] as Provider[]) {
    const model = availableModels().filter((m) => m.provider === provider).sort((a, b) => a.inPrice - b.inPrice)[0];
    if (!model) continue;
    try {
      await streamChat({ model, system: "Reply with OK.", messages: [{ role: "user", content: "ping" }], maxTokens: 64 });
      log(`  ✓ ${provider} key works (${model.label})`);
    } catch (e) {
      if (isAuthError(e)) {
        disableProvider(provider);
        log(`  ✗ ${provider} key was rejected. ${provider} models are disabled. Fix the key in server/.env.`);
      } else log(`  ? ${provider} could not be verified (${friendlyLlmError(e)}). Keeping it enabled.`);
    }
  }
}
