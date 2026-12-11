import crypto from "node:crypto";
import { promisify } from "node:util";
import { Router, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "./config.js";
import { db, now, uid } from "./db.js";

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: string, len: number) => Promise<Buffer>;
const COOKIE = "td_session";
const SESSION_MS = 30 * 24 * 3600 * 1000;

async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${(await scrypt(pw, salt, 64)).toString("hex")}`;
}

async function verifyPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  const got = await scrypt(pw, salt, 64);
  return crypto.timingSafeEqual(got, Buffer.from(hash, "hex"));
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function startSession(res: Response, userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(sha(token), userId, now() + SESSION_MS);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProd,
    maxAge: SESSION_MS,
    path: "/",
  });
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  const row = token
    ? (db.prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?").get(sha(token)) as
        | { user_id: string; expires_at: number }
        | undefined)
    : undefined;
  if (!row || row.expires_at < now()) return void res.status(401).json({ error: "Please sign in." });
  req.userId = row.user_id;
  next();
}

const creds = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email.").max(200),
  password: z.string().min(8, "Password must be at least 8 characters.").max(200),
});

export const authRouter = Router();
authRouter.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));

authRouter.post("/signup", async (req, res) => {
  const parsed = creds.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.issues[0].message });
  const { email, password } = parsed.data;
  if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email))
    return void res.status(409).json({ error: "An account with this email already exists." });
  const id = uid();
  db.prepare("INSERT INTO users VALUES (?, ?, ?, ?)").run(id, email, await hashPassword(password), now());
  startSession(res, id);
  res.json({ id, email });
});

authRouter.post("/login", async (req, res) => {
  const parsed = creds.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: "Invalid email or password." });
  const user = db.prepare("SELECT id, pw_hash FROM users WHERE email = ?").get(parsed.data.email) as
    | { id: string; pw_hash: string }
    | undefined;
  if (!user || !(await verifyPassword(parsed.data.password, user.pw_hash)))
    return void res.status(401).json({ error: "Invalid email or password." });
  startSession(res, user.id);
  res.json({ id: user.id, email: parsed.data.email });
});

authRouter.post("/logout", (req, res) => {
  const token = req.cookies?.[COOKIE];
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, (req, res) => {
  const u = db.prepare("SELECT id, email FROM users WHERE id = ?").get(req.userId);
  res.json(u);
});
