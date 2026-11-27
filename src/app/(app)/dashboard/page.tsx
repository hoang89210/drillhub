import MonitorDashboard from "@/components/MonitorDashboard";
import { dataSource, getPool } from "@/lib/data";
import { getMonitorSummary } from "@/lib/monitor/summary";

export const dynamic = "force-dynamic";

async function projectId(): Promise<string | undefined> {
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return undefined;
  const r = await getPool().query<{ id: string }>("select id from monitor.project order by created_at limit 1");
  return r.rows[0]?.id;
}

export default async function DashboardPage() {
  const id = await projectId();
  const summary = id ? await getMonitorSummary(id).catch(() => undefined) : undefined;
  if (!summary) {
    return (
      <div className="rounded border border-line bg-panel p-6">
        <h1 className="text-xl font-semibold">Dashboard quan trắc</h1>
        <p className="mt-2 text-muted">
          Chưa có dữ liệu (DATA_SOURCE=memory hoặc schema <code>monitor</code> chưa có dự án).
          Import workbook sau khi Sa áp migration 0006.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Dashboard quan trắc</h1>
      <MonitorDashboard summary={summary} />
    </div>
  );
}
