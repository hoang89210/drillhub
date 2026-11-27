import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

const KINDS = ["total_station", "level", "inclinometer_probe", "other"];
const numOrNull = (v: unknown) => v ? String(v) : null;

export const GET = safe(async (req: Request) => {
  const s = await requirePermission("view");
  if (s instanceof Response) return s;
  const projectId = new URL(req.url).searchParams.get("projectId");
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) return jsonError(400, "BAD_PROJECT", "Thiếu projectId.");
  const q = await getPool().query(
    "select id,kind,name,serial,calibrated_until from monitor.equipment where project_id=$1 order by kind,name", [projectId],
  );
  return NextResponse.json({ ok: true, equipment: q.rows });
});

export const POST = safe(async (req: Request) => {
  const s = await requirePermission("import");
  if (s instanceof Response) return s;
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const kind = String(body.kind ?? "");
  const name = String(body.name ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !KINDS.includes(kind) || !name) {
    return jsonError(400, "BAD_EQUIPMENT", "Thiếu projectId, loại máy hợp lệ hoặc tên máy.");
  }
  const id = randomUUID();
  await getPool().query(
    `insert into monitor.equipment (id,project_id,kind,name,serial,calibrated_until)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (project_id,kind,name) do update set serial=excluded.serial,calibrated_until=excluded.calibrated_until`,
    [id, projectId, kind, name, numOrNull(body.serial), numOrNull(body.calibratedUntil)],
  );
  return NextResponse.json({ ok: true, id });
});
