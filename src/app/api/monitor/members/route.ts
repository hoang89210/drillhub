import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

const ROLES = ["viewer", "monitoring", "pm_supervision", "contractor"];

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  const projectId = new URL(req.url).searchParams.get("projectId");
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  const q = await getPool().query(
    "select id,user_email,role,created_at from monitor.project_member where project_id=$1 order by role,user_email", [projectId],
  );
  return NextResponse.json({ ok: true, members: q.rows });
});

/** Grant a real account access to one project (admin only). */
export const POST = safe(async (req: Request) => {
  const s = await requirePermission("configure");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const email = String(body.email ?? "");
  const role = String(body.role ?? "viewer");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !ROLES.includes(role)) {
    return jsonError(400, "BAD_MEMBER", "Thiếu projectId/email hợp lệ hoặc role.");
  }
  await getPool().query(
    `insert into monitor.project_member (id,project_id,user_email,role,created_by)
     values ($1,$2,$3,$4,$5)
     on conflict (project_id,user_email) do update set role=excluded.role`,
    [randomUUID(), projectId, email, role, s.sub],
  );
  return NextResponse.json({ ok: true, projectId, email, role });
});
