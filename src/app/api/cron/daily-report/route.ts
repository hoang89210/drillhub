import { NextResponse } from "next/server";
import { cronGuard } from "@/lib/cron";
import { getLiveSnapshot } from "@/lib/data";
import { safe } from "@/lib/http";
import { sendDailyReport } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/** 18:00 Asia/Bangkok (vercel.json "0 11 * * *"): evaluate alerts + send the daily report. */
async function handler(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  const date = todayBangkok();
  const { repo, snap } = await getLiveSnapshot();
  // Only a REAL send blocks the day; dry-run / failed records don't (QA PR2 #7).
  if (await repo.wasReportSent(date)) return NextResponse.json({ skipped: true, reason: "already sent for this date" });
  const rec = await sendDailyReport({ repo, snap, date, isTest: false });
  return NextResponse.json({ id: rec.id, date, status: rec.status, provider: rec.provider, recipients: rec.recipients.length });
}
export const GET = safe(handler);
export const POST = safe(handler);
