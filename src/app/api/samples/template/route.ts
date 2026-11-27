import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { safe } from "@/lib/http";
import { buildSampleWorkbook } from "@/lib/ingest/sampleWorkbook";
import { todayBangkok } from "@/lib/util/dates";

/** Download the sample template (SIMULATED data, dated relative to today). ?errors=1 adds demo row errors. */
export const GET = safe(async (req: Request) => {
  const auth = await requirePermission("view");
  if (auth instanceof NextResponse) return auth;
  const withErrors = new URL(req.url).searchParams.get("errors") === "1";
  const buf = await buildSampleWorkbook({ asOf: todayBangkok(), withErrors });
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="drillhub_mau${withErrors ? "_co_loi" : ""}_gia_lap.xlsx"`,
    },
  });
});
