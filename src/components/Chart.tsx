"use client";

import * as echarts from "echarts";
import { useEffect, useRef } from "react";

/** Thin ECharts wrapper (dark theme). `option` must be JSON-serialisable (built on the server). */
export default function Chart({ option, height = 280 }: { option: Record<string, unknown>; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, "dark", { renderer: "canvas" });
    chart.setOption({ backgroundColor: "transparent", textStyle: { fontFamily: "Inter, Segoe UI, Roboto, sans-serif" }, ...(option as echarts.EChartsOption) });
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.dispose();
    };
  }, [option]);
  return <div ref={ref} style={{ height, width: "100%" }} />;
}
