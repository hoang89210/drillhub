import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import NavLinks from "@/components/NavLinks";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { getLiveSnapshot, repositoryMode } from "@/lib/data";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { repo, snap } = await getLiveSnapshot();
  const open = (await repo.listAlertEvents(500)).filter((e) => e.status === "open").length;
  return (
    <div className="flex min-h-screen flex-col">
      {snap.project.isDemo ? (
        <div className="bg-amber-400 px-4 py-1.5 text-center text-xs font-bold text-amber-950">
          DỮ LIỆU GIẢ LẬP — chỉ để demo, không phải số liệu thực tế của dự án
          {repositoryMode() === "memory-fallback" ? " · DATA_SOURCE=postgres: adapter DB đang được bật, tạm hiển thị dữ liệu giả lập (xem /api/health/db)" : ""}
        </div>
      ) : null}
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-base font-bold tracking-tight text-sky-300">DrillHub</div>
              <div className="max-w-[420px] truncate text-[11px] text-muted" title={snap.project.name}>
                {snap.project.code} · {snap.project.name}
              </div>
            </div>
            <NavLinks alertCount={open} />
          </div>
          <div className="flex items-center gap-3 text-xs text-muted">
            <span>
              {session.sub} · <b className="text-fg">{ROLE_LABEL[session.role]}</b>
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5">{children}</main>
      <footer className="border-t border-line px-4 py-2 text-center text-[11px] text-muted">
        DrillHub MVP · nguồn dữ liệu: {repo.kind === "memory" ? "giả lập trong bộ nhớ" : "Postgres"} · giờ Asia/Bangkok (UTC+7)
      </footer>
    </div>
  );
}
