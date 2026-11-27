"use client";

import dynamic from "next/dynamic";

/** MapLibre touches window/WebGL on import -> client-only. */
const SiteMapLazy = dynamic(() => import("./SiteMap"), {
  ssr: false,
  loading: () => <div className="flex h-full min-h-[300px] items-center justify-center rounded-lg border border-line bg-panel2 text-sm text-muted">Đang tải bản đồ vệ tinh…</div>,
});
export default SiteMapLazy;
