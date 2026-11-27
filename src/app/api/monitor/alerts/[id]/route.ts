import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Ack / resolve an alert. Allowed for admin and manager (viewer stays read-only). */
export const POST = safe(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const session = await requirePermission("resolve_alert");
  if (session instanceof Response) return session;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(400, "BAD_ID", "Mã cảnh báo không hợp lệ.");
  const body = await req.json().catch(() => ({})) as { action?: string; note?: string };
  const action = body.action === "ack" ? "ack" : body.action === "resolve" ? "resolved" : undefined;
  if (!action) return jsonError(400, "BAD_ACTION", "action phải là ack hoặc resolve.");
  const pool = getPool();
  const result = await pool.query(
    `update monitor.alert_event set status=$2,
       ack_at = case when $2='ack' then now() else ack_at end,
       ack_by = case when $2='ack' then $3 else ack_by end,
       resolved_at = case when $2='resolved' then now() else resolved_at end,
       resolved_by = case when $2='resolved' then $3 else resolved_by end,
       note = coalesce($4, note)
     where id=$1 and status <> 'resolved' returning id, status`,
    [id, action, session.sub, body.note ?? null],
  );
  if (result.rowCount === 0) return jsonError(404, "ALERT_NOT_FOUND", "Không tìm thấy cảnh báo đang mở.");
  await pool.query(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,$2,'alert_event',$3,null,$4,now())`,
    [session.sub, action, id, JSON.stringify({ status: action, note: body.note ?? null })],
  );
  return NextResponse.json({ ok: true, id, status: action });
});
