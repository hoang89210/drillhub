import { NextResponse } from "next/server";
import { alertsResponse, isAlertStatusFilter } from "@/lib/alerts/filter";
import { requirePermission } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { jsonError, safe } from "@/lib/http";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/**
 * GET: evaluates now (lazy, DECISIONS #7) and returns stored events: always {open, ack, resolved};
 * with ?status=open|ack|resolved|active|all also `events` = that filtered list (newest first).
 */
export const GET = safe(async (req: Request) => {
  const auth = await requirePermission("view");
  if (auth instanceof NextResponse) return auth;
  const status = new URL(req.url).searchParams.get("status");
  if (status !== null && !isAlertStatusFilter(status)) return jsonError(400, "BAD_STATUS", "status phải là open | ack | resolved | active | all.");
  const { repo, snap } = await getLiveSnapshot();
  await runAlerts(repo, snap, todayBangkok());
  return NextResponse.json(alertsResponse(await repo.listAlertEvents(500), status));
});
