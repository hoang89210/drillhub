"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function ResolveButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/alerts/resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [id] }) });
        setBusy(false);
        router.refresh();
      }}
    >
      Đóng
    </button>
  );
}
