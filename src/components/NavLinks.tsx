"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** M0: only the home placeholder. Monitoring screens come back in M1. */
const LINKS = [{ href: "/", label: "Trang chủ" }];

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
