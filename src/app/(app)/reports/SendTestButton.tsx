"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function SendTestButton({ date }: { date: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button
        className="btn btn-primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const res = await fetch("/api/reports/send-test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date }) });
          const j = await res.json().catch(() => ({}));
          setBusy(false);
          setMsg(j.message ?? (res.ok ? "Xong" : "Lỗi"));
          router.refresh();
        }}
      >
        {busy ? "Đang gửi…" : "Gửi thử"}
      </button>
      {msg ? <span className="text-xs text-muted">{msg}</span> : null}
    </span>
  );
}
