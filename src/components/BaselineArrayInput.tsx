"use client";

import type { BaselineDraft } from "@/lib/monitor/baselineExcel";

export type { BaselineDraft };

/** Kỳ đầu is one value per depth and direction, not a single number. */
export default function BaselineArrayInput({
  rows, onChange,
}: {
  rows: BaselineDraft[];
  onChange: (rows: BaselineDraft[]) => void;
}) {
  const edit = (index: number, key: "diffA" | "diffB", raw: string) => {
    const value = raw === "" ? null : Number(raw);
    onChange(rows.map((row, i) => i === index ? {
      ...row,
      [key]: value !== null && Number.isFinite(value) ? value : null,
    } : row));
  };
  return (
    <div className="overflow-x-auto rounded border border-line bg-panel">
      <div className="p-2 text-xs text-muted">Kỳ đầu: mỗi độ sâu một giá trị hướng A (A0−A180) và hướng B (B0−B180).</div>
      <table className="w-full text-xs">
        <thead className="text-muted">
          <tr>
            <th className="p-2 text-left">Depth</th>
            <th className="p-2 text-left">Hướng A</th>
            <th className="p-2 text-left">Hướng B</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.depth}-${index}`} className="border-t border-line">
              <td className="p-2">{row.depth}</td>
              <td className="p-1">
                <input className="input w-28" type="number" step="any" value={row.diffA ?? ""} onChange={(e) => edit(index, "diffA", e.target.value)} />
              </td>
              <td className="p-1">
                <input className="input w-28" type="number" step="any" value={row.diffB ?? ""} onChange={(e) => edit(index, "diffB", e.target.value)} />
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td className="p-3 text-muted" colSpan={3}>Chưa có độ sâu. Hãy tải số đang xem hoặc file .acf.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
