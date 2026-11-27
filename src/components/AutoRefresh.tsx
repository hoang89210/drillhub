"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-fetch server data every `seconds` while the tab is visible ("live" positions/status). */
export default function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  const [at, setAt] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
        setAt(new Date());
      }
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted" title={`Tự cập nhật mỗi ${seconds} giây`}>
      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" /> Live · {at.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" })}
    </span>
  );
}
