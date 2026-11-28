import MonitorDashboard from "@/components/MonitorDashboard";
import { dataSource, getPool } from "@/lib/data";
import { getMonitorSummary, listSurveyCycles, type CycleOption } from "@/lib/monitor/summary";

export const dynamic = "force-dynamic";

async function projectId(): Promise<string | undefined> {
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return undefined;
  const r = await getPool().query<{ id: string }>("select id from monitor.project order by created_at limit 1");
  return r.rows[0]?.id;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ projectId?: string; toDate?: string }> }) {
  const params = await searchParams;
  const requested = params.projectId;
  const id = requested && /^[0-9a-f-]{36}$/i.test(requested) ? requested : await projectId();
  const toDate = params.toDate && /^\d{4}-\d{2}-\d{2}$/.test(params.toDate) ? params.toDate : undefined;
  const [summary, cycles] = id
    ? await Promise.all([
      getMonitorSummary(id, { toDate }).catch(() => undefined),
      listSurveyCycles(id).catch(() => [] as CycleOption[]),
    ])
    : [undefined, [] as CycleOption[]];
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
      <MonitorDashboard summary={summary} cycles={cycles} toDate={toDate} projectId={id} />
    </div>
  );
}
