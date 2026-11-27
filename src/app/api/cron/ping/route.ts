import { NextResponse } from "next/server";
import { cronGuard } from "@/lib/cron";

export const dynamic = "force-dynamic";

/**
 * Cron skeleton (M0): proves Bearer $CRON_SECRET auth end to end; does nothing and is NOT scheduled
 * in vercel.json. The monitoring report cron replaces it in M1.
 */
async function handler(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, job: "ping", time: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
}

export const GET = handler;
export const POST = handler;
