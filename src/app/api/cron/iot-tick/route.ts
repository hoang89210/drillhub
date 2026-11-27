import { NextResponse } from "next/server";
import { cronGuard } from "@/lib/cron";
import { getLiveSnapshot } from "@/lib/data";
import { safe } from "@/lib/http";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/** Daily IoT simulator catch-up (the lazy tick also runs on every read) + alert evaluation. */
async function handler(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  const { repo, snap } = await getLiveSnapshot();
  const r = await runAlerts(repo, snap, todayBangkok());
  return NextResponse.json({ ok: true, iotReadings: snap.iot.length, newAlerts: r.inserted.length });
}
export const GET = safe(handler);
export const POST = safe(handler);
