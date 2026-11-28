import InclDashboard from "@/components/InclDashboard";
import { dataSource, getPool } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Prefer a project that actually has inclinometer instruments, otherwise the first project. */
async function defaultProjectId(): Promise<string> {
  if (dataSource() !== "postgres" || !process.env.DATABASE_URL) return "";
  const q = await getPool().query<{ project_id: string }>(
    `select i.project_id from monitor.instrument i
     join monitor.project p on p.id=i.project_id
     where i.type_code='inclinometer'
     group by i.project_id,p.created_at
     order by count(*) desc,p.created_at
     limit 1`,
  );
  if (q.rows[0]?.project_id) return q.rows[0].project_id;
  const first = await getPool().query<{ id: string }>("select id from monitor.project order by created_at limit 1");
  return first.rows[0]?.id ?? "";
}

export default async function InclinometerPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId: requested } = await searchParams;
  const projectId = requested && /^[0-9a-f-]{36}$/i.test(requested) ? requested : await defaultProjectId();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Inclinometer — profile theo độ sâu</h1>
        <p className="text-sm text-muted">Chọn điểm, chu kỳ, có thể so sánh với kỳ trước. Số đọc thô không tự quy đổi sang mm nếu chưa có hệ số hiệu chuẩn.</p>
      </div>
      <InclDashboard initialProjectId={projectId} />
    </div>
  );
}
