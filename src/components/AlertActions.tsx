"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Xác nhận (open -> ack) / Đóng (-> resolved). Server re-checks the role (manager/admin). */
export default function AlertActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"ack" | "resolve" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function act(kind: "ack" | "resolve") {
    setBusy(kind);
    setErr(null);
    const res = await fetch(`/api/alerts/${kind}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [id] }) }).catch(() => null);
    if (!res || !res.ok) setErr(((await res?.json().catch(() => null)) as { message?: string } | null)?.message ?? "Lỗi");
    setBusy(null);
    router.refresh();
  }
  return (
    <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
      {status === "open" ? (
        <button className="btn px-2.5 py-1 text-xs" disabled={!!busy} onClick={() => act("ack")} title="Đã biết, đang xử lý (vẫn hiện trong báo cáo)">
          {busy === "ack" ? "…" : "Xác nhận"}
        </button>
      ) : null}
      <button className="btn px-2.5 py-1 text-xs" disabled={!!busy} onClick={() => act("resolve")} title="Đóng cảnh báo (sẽ báo lại nếu vi phạm tiếp diễn)">
        {busy === "resolve" ? "…" : "Đóng"}
      </button>
      {err ? <span className="text-[11px] text-red-300">{err}</span> : null}
    </span>
  );
}
