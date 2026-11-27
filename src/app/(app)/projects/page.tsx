import ProjectsPanel from "@/components/ProjectsPanel";

export const dynamic = "force-dynamic";

export default function ProjectsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Dự án quan trắc</h1>
      <ProjectsPanel />
    </div>
  );
}
