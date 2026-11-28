import InclDashboard from "@/components/InclDashboard";

export const dynamic = "force-dynamic";

export default async function InclinometerPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId = "" } = await searchParams;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Inclinometer — profile theo độ sâu</h1>
        <p className="text-sm text-muted">Chọn điểm, chu kỳ, có thể so sánh với kỳ trước. Số đọc thô không tự quy đổi sang mm nếu chưa có hệ số hiệu chuẩn.</p>
      </div>
      <InclDashboard projectId={projectId} />
    </div>
  );
}
