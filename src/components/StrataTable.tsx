import { fmt } from "@/components/ui";
import type { DataSnapshot } from "@/lib/domain/types";

/** Stratigraphy + SPT for one borehole (text is React-escaped; Excel content is untrusted). */
export default function StrataTable({ snap, code }: { snap: DataSnapshot; code: string }) {
  const layers = snap.soilLayers.filter((l) => l.boreholeCode === code).sort((a, b) => a.fromDepth - b.fromDepth);
  const spts = snap.sptTests.filter((t) => t.boreholeCode === code).sort((a, b) => a.depth - b.depth);
  const hole = snap.boreholes.find((b) => b.code === code);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <div className="mb-2 text-xs text-muted">
          Mực nước ngầm: {hole?.groundwaterDepth != null ? `${fmt(hole.groundwaterDepth)} m` : "—"} · Cao độ: {hole?.elevation != null ? `${fmt(hole.elevation)} m` : "—"}
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th>Từ–đến (m)</th>
              <th>Ký hiệu</th>
              <th>Mô tả đất</th>
            </tr>
          </thead>
          <tbody>
            {layers.map((l) => (
              <tr key={l.id}>
                <td className="num whitespace-nowrap">
                  {fmt(l.fromDepth)} – {fmt(l.toDepth)}
                </td>
                <td>{l.layerCode ?? "—"}</td>
                <td className="break-words">{l.description}</td>
              </tr>
            ))}
            {layers.length === 0 ? (
              <tr>
                <td colSpan={3} className="text-muted">
                  Chưa có mô tả địa tầng.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div>
        <div className="mb-2 text-xs text-muted">Thí nghiệm SPT ({spts.length})</div>
        <table className="tbl">
          <thead>
            <tr>
              <th className="num">Độ sâu (m)</th>
              <th className="num">n1 / n2 / n3</th>
              <th className="num">N</th>
              <th>Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {spts.map((t) => (
              <tr key={t.id}>
                <td className="num">{fmt(t.depth)}</td>
                <td className="num">
                  {t.n1 ?? "—"} / {t.n2 ?? "—"} / {t.n3 ?? "—"}
                </td>
                <td className={`num font-semibold ${t.refusal || t.n > 50 ? "text-amber-300" : ""}`}>
                  {t.n}
                  {t.refusal ? " (chối)" : ""}
                </td>
                <td className="text-muted">{[t.raw, t.note].filter(Boolean).join(" · ") || ""}</td>
              </tr>
            ))}
            {spts.length === 0 ? (
              <tr>
                <td colSpan={4} className="text-muted">
                  Chưa có SPT.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
