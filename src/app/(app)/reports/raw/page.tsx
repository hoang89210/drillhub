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
        <p className="text-sm text-muted">Bảng sáng inclinometer. Kỳ đầu là mảng theo độ sâu: hướng A = A0−A180, hướng B = B0−B180. Không phải một số.</p>
      </div>
      <ReportRawPanel initialProjectId={projectId} initialInstrumentId={instrumentId} initialSurveyedAt={surveyedAt} />
    </div>
  );
}
