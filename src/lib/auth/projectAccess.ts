import "server-only";
import { getPool, dataSource } from "@/lib/data";
import type { Session } from "./session";

/**
 * Project scope for M3: admin/manager see all; viewer sees only assigned projects.
 * Demo users without DB access keep the M1 behaviour (all projects) for local dev.
 */
export async function accessibleProjectIds(session: Session): Promise<string[] | null> {
  if (session.role !== "viewer") return null; // null = all
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return null;
  const q = await getPool().query<{ project_id: string }>(
    "select project_id from monitor.project_member where lower(user_email)=lower($1)", [session.sub],
  );
  return q.rows.map((r) => r.project_id);
}

export async function requireProjectAccess(session: Session, projectId: string): Promise<boolean> {
  const allowed = await accessibleProjectIds(session);
  return allowed === null || allowed.includes(projectId);
}
