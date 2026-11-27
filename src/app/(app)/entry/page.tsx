import ManualEntryForm from "@/components/ManualEntryForm";

export const dynamic = "force-dynamic";

export default async function EntryPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId } = await searchParams;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Nhập số đo tay</h1>
        <p className="text-sm text-muted">Lưu số đo gốc và tính lại derived trong cùng transaction; cảnh báo được đánh giá ngay.</p>
      </div>
      <ManualEntryForm initialProjectId={projectId} />
      <p className="text-sm text-muted">
        Cần ảnh/profile/file máy? <a className="text-accent underline" href={`/entry/field?projectId=${projectId ?? ""}`}>Mở nhập hiện trường</a>
      </p>
    </div>
  );
}
