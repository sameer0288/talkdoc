import path from "node:path";

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 4000),
  dataDir: path.resolve(env.DATA_DIR ?? "data"),
  /** Downloaded model weights (embeddings, OCR language data); shareable across data dirs. */
  cacheDir: path.resolve(env.MODEL_CACHE_DIR ?? path.join(env.DATA_DIR ?? "data", "cache")),
  isProd: env.NODE_ENV === "production",
  maxUploadMb: Number(env.MAX_UPLOAD_MB ?? 50),
  anthropicKey: env.ANTHROPIC_API_KEY ?? "",
  geminiKey: env.GEMINI_API_KEY ?? "",
};

export type Provider = "anthropic" | "gemini";
export type Tier = "fast" | "balanced" | "best";

export interface ModelInfo {
  id: string;
  label: string;
  provider: Provider;
  tier: Tier;
  /** USD per 1M tokens. Gemini prices are estimates: verify against Google's pricing page. */
  inPrice: number;
  outPrice: number;
}

export const MODELS: ModelInfo[] = [
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", provider: "anthropic", tier: "fast", inPrice: 0.1, outPrice: 0.5 },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", provider: "anthropic", tier: "balanced", inPrice: 2, outPrice: 10 },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", provider: "anthropic", tier: "best", inPrice: 4, outPrice: 20 },
  { id: env.GEMINI_FAST_MODEL ?? "gemini-3.5-flash", label: "Gemini Flash", provider: "gemini", tier: "fast", inPrice: 0.3, outPrice: 2.5 },
  { id: env.GEMINI_BEST_MODEL ?? "gemini-2.5-pro", label: "Gemini Pro", provider: "gemini", tier: "best", inPrice: 1.25, outPrice: 10 },
];

export const hasProvider = (p: Provider) => (p === "anthropic" ? !!config.anthropicKey : !!config.geminiKey);
export const availableModels = () => MODELS.filter((m) => hasProvider(m.provider));
export const findModel = (id: string) => availableModels().find((m) => m.id === id);

export const costUsd = (m: ModelInfo, inTok: number, outTok: number) =>
  (inTok * m.inPrice + outTok * m.outPrice) / 1_000_000;
