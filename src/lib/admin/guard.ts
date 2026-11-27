import "server-only";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import type { Session } from "@/lib/auth/session";

/** Admin-only API guard ("configure" = admin in the role matrix). 401 anon, 403 viewer/manager. */
export async function requireAdmin(): Promise<Session | NextResponse> {
  return requirePermission("configure");
}

export async function readJson(req: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown> | NextResponse> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return NextResponse.json({ error: "PAYLOAD_TOO_LARGE", message: "Body quá lớn." }, { status: 413 });
  const text = await req.text();
  if (text.length > maxBytes) return NextResponse.json({ error: "PAYLOAD_TOO_LARGE", message: "Body quá lớn." }, { status: 413 });
  try {
    const v = JSON.parse(text || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not object");
    return v as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Body phải là JSON object." }, { status: 400 });
  }
}

export const NO_STORE = { "cache-control": "no-store" };
