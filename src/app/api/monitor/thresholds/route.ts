import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/server";
import { jsonError, safe } from "@/lib/http";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Configure a threshold explicitly. Never invent levels for items the client has not confirmed. */
export const POST = safe(async (req: Request) => {
  const session = await requirePermission("configure");
  if (session instanceof Response) return session;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "BAD_JSON", "Không đọc được nội dung.");
  const projectId = String(body.projectId ?? "");
  const quantity = String(body.quantity ?? "");
  const unit = String(body.unit ?? "");
  const source = String(body.source ?? "");
  const typeCode = body.typeCode ? String(body.typeCode) : null;
  const instrumentId = body.instrumentId ? String(body.instrumentId) : null;
  const validFrom = String(body.validFrom ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !quantity || !unit || !source || !validFrom || (!typeCode && !instrumentId)) {
    return jsonError(400, "BAD_THRESHOLD", "Thiếu projectId, loại/điểm, đại lượng, đơn vị, nguồn hoặc hiệu lực.");
  }
  const levels = [body.level1, body.level2, body.level3].map((v) =>
    v === null || v === undefined || v === "" ? null : Number(v));
  if (levels.some((v) => v !== null && !Number.isFinite(v))) return jsonError(400, "BAD_LEVEL", "Ngưỡng phải là số.");
  const condition = body.condition && typeof body.condition === "object" ? body.condition : {};
  const id = randomUUID();
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return jsonError(503, "DB_NOT_READY", "Chưa nối CSDL quan trắc.");
  await getPool().query(
    `insert into monitor.threshold_set
      (id,project_id,type_code,instrument_id,quantity,unit,basis,comparison,level1,level2,level3,valid_from,valid_to,condition,source,note,created_by)
     values ($1,$2,$3,$4,$5,$6,'baseline','abs',$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [id, projectId, typeCode, instrumentId, quantity, unit, ...levels, validFrom,
      body.validTo ? String(body.validTo) : null, JSON.stringify(condition), source,
      body.note ? String(body.note) : null, session.sub],
  );
  await getPool().query(
    `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
     values ($1,'configure','threshold_set',$2,null,$3,now())`,
    [session.sub, id, JSON.stringify({ quantity, unit, levels, source })],
  );
  return NextResponse.json({ ok: true, id });
});
