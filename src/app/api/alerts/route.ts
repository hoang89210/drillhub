import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { safe } from "@/lib/http";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/** GET: evaluates now (lazy, DECISIONS #7) and returns stored events (open first). */
export const GET = safe(async () => {
  const auth = await requirePermission("view");
  if (auth instanceof NextResponse) return auth;
  const { repo, snap } = await getLiveSnapshot();
  await runAlerts(repo, snap, todayBangkok());
  const events = await repo.listAlertEvents(500);
  return NextResponse.json({ open: events.filter((e) => e.status === "open"), resolved: events.filter((e) => e.status === "resolved") });
});
