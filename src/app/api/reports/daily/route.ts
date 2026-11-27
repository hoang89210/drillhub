import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { isIsoDateParam, jsonError, safe } from "@/lib/http";
import { buildDailyReport, renderReportCsv, renderReportHtml } from "@/lib/report/daily";
import { appUrl, reportAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";

/** GET ?date=YYYY-MM-DD&format=json|html|csv */
export const GET = safe(async (req: Request) => {
  const auth = await requirePermission("view");
  if (auth instanceof NextResponse) return auth;
  const url = new URL(req.url);
  const date = url.searchParams.get("date") ?? todayBangkok();
  if (!isIsoDateParam(date)) return jsonError(400, "BAD_DATE", "Ngày phải có dạng YYYY-MM-DD.");
  const format = url.searchParams.get("format") ?? "json";
  const { repo, snap } = await getLiveSnapshot();
  const report = buildDailyReport(snap, date, await reportAlerts(repo, snap, date));
  if (format === "html") return new Response(renderReportHtml(report, { appUrl: appUrl() }), { headers: { "content-type": "text/html; charset=utf-8" } });
  if (format === "csv") {
    return new Response(renderReportCsv(report), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="bao-cao-khoan-${date}.csv"` },
    });
  }
  if (format !== "json") return jsonError(400, "BAD_FORMAT", "format phải là json, html hoặc csv.");
  return NextResponse.json(report);
});
