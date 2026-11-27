import "server-only";
import { checkCronAuth } from "@/lib/auth/server";
import { jsonError } from "@/lib/http";

/** Cron endpoints: Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET`. */
export function cronGuard(req: Request): Response | null {
  if (!process.env.CRON_SECRET) return jsonError(503, "NOT_CONFIGURED", "CRON_SECRET chưa được cấu hình.");
  if (!checkCronAuth(req)) return jsonError(401, "UNAUTHORIZED", "Sai hoặc thiếu CRON_SECRET.");
  return null;
}
