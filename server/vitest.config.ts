import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      DATA_DIR: path.join(os.tmpdir(), `talkdoc-test-${process.pid}`),
      MODEL_CACHE_DIR: path.resolve("data/cache"),
      ANTHROPIC_API_KEY: "test-key",
      GEMINI_API_KEY: "",
    },
    testTimeout: 240_000,
    hookTimeout: 240_000,
    fileParallelism: false,
  },
});
