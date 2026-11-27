"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/dashboard", label: "Tổng quan" },
  { href: "/map", label: "Bản đồ" },
  { href: "/rigs", label: "Máy khoan" },
  { href: "/boreholes", label: "Hố khoan" },
  { href: "/alerts", label: "Cảnh báo" },
  { href: "/reports", label: "Báo cáo ngày" },
  { href: "/import", label: "Nhập Excel" },
];

export default function NavLinks({ alertCount, isAdmin = false }: { alertCount: number; isAdmin?: boolean }) {
  const path = usePathname();
  const links = isAdmin ? [...LINKS, { href: "/admin/data-sources", label: "Nguồn dữ liệu" }] : LINKS;
  return (
    <nav className="flex flex-wrap gap-1">
      {links.map((l) => {
        const active = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-sky-600/20 text-sky-300" : "text-muted hover:text-fg"}`}
          >
            {l.label}
            {l.href === "/alerts" && alertCount > 0 ? <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[11px] text-white">{alertCount}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
