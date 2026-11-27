import { createHash } from "node:crypto";

/**
 * Client IP for rate limiting. On Vercel only the platform-set headers are trusted
 * (x-vercel-forwarded-for, then x-real-ip — Vercel overwrites both). Elsewhere proxy headers are
 * ignored unless TRUST_PROXY=1 (otherwise anyone could spoof them) — QA PR2 #5.
 */
export function clientIp(h: Headers, env: NodeJS.ProcessEnv = process.env): string {
  if (env.VERCEL) return h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
  if (env.TRUST_PROXY === "1") return h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",").pop()?.trim() || "local";
  return "local";
}

/** Limiter keys are hashed so no raw email/IP is stored in drill.login_attempt. */
export function limiterKey(kind: "ip" | "email", value: string): string {
  return createHash("sha256").update(`drillhub-login|${kind}|${value.trim().toLowerCase()}`).digest("hex");
}

export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_WINDOW_MS = 15 * 60_000;

/** Tiny fixed-window in-memory limiter (per instance) — only for non-security throttles (e.g. "Gửi thử"). */
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfterS: number } {
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterS: 0 };
  }
  b.count++;
  if (b.count > limit) return { ok: false, retryAfterS: Math.ceil((b.resetAt - now) / 1000) };
  return { ok: true, retryAfterS: 0 };
}
