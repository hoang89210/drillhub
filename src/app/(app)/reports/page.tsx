import ReportsPanel from "@/components/ReportsPanel";
import { currentSession } from "@/lib/auth/server";
import { can } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId = "" } = await searchParams;
  const session = await currentSession();
  const canManage = can(session?.role, "send_report");
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Phát hành & gửi báo cáo</h1>
      <ReportsPanel projectId={projectId} canManage={canManage} />
    </div>
  );
}
