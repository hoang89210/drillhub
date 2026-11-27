import { NextResponse } from "next/server";
import { RULE_META, sanitizeRule } from "@/lib/alerts/rules";
import { requirePermission } from "@/lib/auth/server";
import { getLiveSnapshot, getRepository } from "@/lib/data";
import { runAlerts } from "@/lib/services";
import { todayBangkok } from "@/lib/util/dates";
import { jsonError, safe } from "@/lib/http";

export const GET = safe(async () => {
  const auth = await requirePermission("view");
  if (auth instanceof NextResponse) return auth;
  const repo = await getRepository();
  return NextResponse.json({ rules: await repo.listAlertRules(), meta: RULE_META });
});

/** PUT/POST { rules: [{ id, enabled?, severity?, name?, params? }] } — admin only; invalid values => 400, nothing saved. */
async function update(req: Request) {
  const auth = await requirePermission("configure");
  if (auth instanceof NextResponse) return auth;
  let body: { rules?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "BAD_JSON", "Dữ liệu gửi lên không hợp lệ.");
  }
  const list = Array.isArray(body?.rules) ? body.rules : body && typeof body === "object" && "id" in body ? [body] : null;
  if (!list || list.length === 0 || list.length > 20) return jsonError(400, "BAD_REQUEST", "Cần { rules: [...] }.");
  const repo = await getRepository();
  const current = await repo.listAlertRules();
  const next = [...current];
  for (const item of list) {
    const id = (item as { id?: unknown })?.id;
    const idx = next.findIndex((r) => r.id === id);
    if (idx < 0) return jsonError(400, "UNKNOWN_RULE", `Không có luật id "${String(id).slice(0, 50)}".`);
    const clean = sanitizeRule(item, next[idx]);
    if (typeof clean === "string") return jsonError(400, "INVALID_RULE", clean);
    next[idx] = clean;
  }
  await repo.saveAlertRules(next);
  // Re-evaluate now: disabled rules close their open alerts, changed thresholds apply immediately.
  const { snap } = await getLiveSnapshot();
  const { resolved } = await runAlerts(repo, snap, todayBangkok());
  return NextResponse.json({ rules: next, resolved });
}
export const PUT = safe(update);
export const POST = safe(update);
