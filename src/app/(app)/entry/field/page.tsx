import FieldTools from "@/components/FieldTools";

export const dynamic = "force-dynamic";

export default async function FieldToolsPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId } = await searchParams;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Nhập hiện trường</h1>
        <p className="text-sm text-muted">Ảnh vết nứt, profile inclinometer và file toàn đạc/bình sai. Không deploy để test.</p>
      </div>
      <FieldTools initialProjectId={projectId} />
    </div>
  );
}
