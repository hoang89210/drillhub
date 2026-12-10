"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** M1: dashboard is the main monitoring screen. */
const LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/dashboard", label: "Quan trắc" },
  { href: "/inclinometer", label: "Inclinometer" },
  { href: "/entry", label: "Nhập liệu" },
  { href: "/projects", label: "Dự án" },
  { href: "/portal", label: "Cổng xem" },
  { href: "/access", label: "Quyền" },
  { href: "/reports", label: "Báo cáo" },
  { href: "/reports/raw", label: "Report_raw" },
];

export default function NavLinks() {
  const path = usePathname();
  return (
    <nav className="flex flex-wrap gap-1">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link key={l.href} href={l.href} className={`rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-sky-600/20 text-sky-300" : "text-muted hover:text-fg"}`}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
