import { createApp } from "./app.js";
import { availableModels, config } from "./config.js";
import { resumePending } from "./documents.js";
import { verifyProviders } from "./llm.js";

createApp().listen(config.port, () => {
  const models = availableModels().map((m) => m.label);
  console.log(`TalkDoc API on http://localhost:${config.port}`);
  console.log(models.length ? `Models: ${models.join(", ")}` : "WARNING: no ANTHROPIC_API_KEY or GEMINI_API_KEY set; answers are disabled.");
  resumePending();
  void verifyProviders();
});
