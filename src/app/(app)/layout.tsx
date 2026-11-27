import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import NavLinks from "@/components/NavLinks";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/server";
import { dataSource } from "@/lib/data";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  if (!session) redirect("/login");
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-base font-bold tracking-tight text-sky-300">DrillHub Quan trắc</div>
              <div className="text-[11px] text-muted">Quan trắc địa kỹ thuật · đang xây dựng (M0)</div>
            </div>
            <NavLinks />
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
        DrillHub Quan trắc · nguồn dữ liệu: {dataSource() === "memory" ? "bộ nhớ (chưa nối DB)" : "Postgres"} · giờ Asia/Bangkok (UTC+7)
      </footer>
    </div>
  );
}
