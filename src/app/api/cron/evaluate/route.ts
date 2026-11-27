import { NextResponse } from "next/server";
import { cronGuard } from "@/lib/cron";
import { getLiveSnapshot } from "@/lib/data";
import { safe } from "@/lib/http";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/** DECISIONS #7b: evaluate all alert rules now (protected by CRON_SECRET). */
async function handler(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  const { repo, snap } = await getLiveSnapshot();
  const r = await runAlerts(repo, snap, todayBangkok());
  return NextResponse.json({ evaluated: r.current.length, inserted: r.inserted.length, autoResolved: r.resolved, open: r.current.map((e) => ({ kind: e.kind, entity: e.entity, dedupeKey: e.dedupeKey })) });
}
export const GET = safe(handler);
export const POST = safe(handler);
