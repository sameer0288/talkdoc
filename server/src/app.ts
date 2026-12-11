import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler } from "express";
import multer from "multer";
import { authRouter, requireAuth } from "./auth.js";
import { chatRouter } from "./chat.js";
import { config } from "./config.js";
import { documentsRouter } from "./documents.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    next();
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/documents", requireAuth, documentsRouter);
  app.use("/api", requireAuth, chatRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === "LIMIT_FILE_SIZE" ? `File is larger than ${config.maxUploadMb} MB.` : err.code === "LIMIT_FILE_COUNT" ? "Too many files at once (max 20)." : "Upload failed.";
      return void res.status(400).json({ error: msg });
    }
    if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: "Malformed request." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong." });
  };
  app.use(onError);
  return app;
}
