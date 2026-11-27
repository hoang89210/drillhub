"use client";

import { useState } from "react";

export default function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const fd = new FormData(e.currentTarget);
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
        });
        setBusy(false);
        if (res.ok) {
          const next = new URLSearchParams(window.location.search).get("next");
          window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
        } else {
          const body = await res.json().catch(() => ({}));
          setError(body.message ?? "Đăng nhập thất bại.");
        }
      }}
    >
      <label className="block text-xs text-muted">
        Email
        <input name="email" type="text" autoComplete="username" required className="input mt-1 w-full" placeholder="admin@demo" />
      </label>
      <label className="block text-xs text-muted">
        Mật khẩu
        <input name="password" type="password" autoComplete="current-password" required className="input mt-1 w-full" />
      </label>
      {error ? <div className="rounded-md bg-red-500/15 px-3 py-2 text-xs text-red-300">{error}</div> : null}
      <button className="btn btn-primary w-full justify-center" disabled={busy}>
        {busy ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
    </form>
  );
}
