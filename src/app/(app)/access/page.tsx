import AccessPanel from "@/components/AccessPanel";

export const dynamic = "force-dynamic";

export default function AccessPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Tài khoản & quyền dự án</h1>
        <p className="text-sm text-muted">Tài khoản thật nằm ở <code>drill.app_user</code>; quyền xem theo dự án nằm ở <code>monitor.project_member</code>.</p>
      </div>
      <AccessPanel />
    </div>
  );
}
