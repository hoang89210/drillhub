import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { getLiveSnapshot } from "@/lib/data";
import { emailConfig } from "@/lib/email/send";
import { isIsoDateParam, jsonError, safe } from "@/lib/http";
import { sendDailyReport } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";
import { rateLimit } from "@/lib/util/ratelimit";

/** "Gửi thử": sends (or dry-runs) today's report to the configured test recipient(s) only. */
export const POST = safe(async (req: Request) => {
  const auth = await requirePermission("send_report");
  if (auth instanceof NextResponse) return auth;
  const rl = rateLimit(`send-test:${auth.sub}`, 5, 10 * 60_000);
  if (!rl.ok) return jsonError(429, "RATE_LIMITED", "Gửi thử quá nhiều lần, vui lòng đợi.", undefined, { "Retry-After": String(rl.retryAfterS) });
  let date = todayBangkok();
  const text = await req.text();
  if (text.trim()) {
    try {
      const body = JSON.parse(text) as { date?: unknown };
      if (body?.date !== undefined) {
        if (typeof body.date !== "string" || !isIsoDateParam(body.date)) return jsonError(400, "BAD_DATE", "Ngày phải có dạng YYYY-MM-DD.");
        date = body.date;
      }
    } catch {
      return jsonError(400, "BAD_JSON", "Dữ liệu gửi lên không hợp lệ.");
    }
  }
  const { repo, snap } = await getLiveSnapshot();
  const rec = await sendDailyReport({ repo, snap, date, isTest: true });
  const cfg = emailConfig();
  return NextResponse.json({
    id: rec.id,
    date: rec.date,
    status: rec.status,
    provider: rec.provider,
    recipients: rec.recipients,
    from: cfg.from,
    error: rec.error,
    message: rec.status === "dry_run" ? "Chế độ dry-run: chưa gửi email thật, HTML đã được tạo." : rec.status === "sent" ? "Đã gửi email thử." : "Gửi thất bại.",
  });
});
