import PortalPanel from "@/components/PortalPanel";

export const dynamic = "force-dynamic";

export default function PortalPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Cổng TVGS / Chủ đầu tư</h1>
        <p className="text-sm text-muted">Chỉ xem: mặt bằng, chuỗi thời gian, cảnh báo và báo cáo đã phát hành.</p>
      </div>
      <PortalPanel />
    </div>
  );
}
