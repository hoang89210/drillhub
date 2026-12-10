import ReportRawPanel from "@/components/ReportRawPanel";

export const dynamic = "force-dynamic";

export default async function ReportRawPage({ searchParams }: {
  searchParams: Promise<{ projectId?: string; instrumentId?: string; surveyedAt?: string }>;
}) {
  const { projectId = "", instrumentId = "", surveyedAt = "" } = await searchParams;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Report_raw</h1>
        <p className="text-sm text-muted">Bảng sáng inclinometer, tính từ số thô đã lưu. Kỳ đầu là ngày chọn ở trên, không tự lấy lần đo sớm nhất.</p>
      </div>
      <ReportRawPanel initialProjectId={projectId} initialInstrumentId={instrumentId} initialSurveyedAt={surveyedAt} />
    </div>
  );
}
