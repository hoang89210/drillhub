# RESULTS M3 Bugfix (3 batch) — Map / biểu đồ / filter / Excel / font PDF

> 28/11/2026 · Nhánh `feat/m3-bugfix` · **Không deploy Vercel** · local `supabase start` + dev server.

## Gate

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | PASS (vendor worker được ignore) |
| `next build` | PASS |
| Golden M1 (`qa-run-m1.mts`) | **31/31** PASS |
| E2E local (M1+M2+M3+bugfix) | **46/46** PASS |

## Batch A — fix lỗi nghiêm trọng

| Việc | Kết quả |
|---|---|
| MapLibre worker: copy `maplibre-gl-worker.mjs` vào `/public`, `setWorkerUrl("/maplibre-gl-worker.mjs")` | PASS — hết `Worker failed to load` (nguyên nhân: Turbopack đổi `import.meta.url`) |
| Middleware cho phép worker public (không redirect `/login`) | PASS HTTP 200 |
| "1 Issue" badge | Hết — badge là Next dev indicator đếm console error từ worker |
| Biểu đồ trống | Chọn mặc định điểm có `series` + fallback `quantity` lấy từ series; hiện thông báo khi điểm chưa có số |
| Import maplibre/echarts | Bắt `catch` tránh unhandled rejection |

## Batch B — filter chu kỳ + nhập Excel

| Việc | Kết quả |
|---|---|
| Dropdown "Lũy kế đến kỳ" trên dashboard (`toDate`) | PASS — `summary` lọc `surveyed_at <= toDate` |
| `listSurveyCycles()` + API `summary?toDate=` | PASS E2E M3-31 |
| `POST /api/monitor/measurements/excel` (exceljs, dryRun preview) | PASS E2E M3-32 (matched=1) |
| UI "Đọc Excel vào bảng" trong `/entry` | Thêm mới; điền vào bảng, user bấm "Lưu chu kỳ này" |

## Batch C — font PDF

| Việc | Kết quả |
|---|---|
| Nhúng font Geist (MPL 2.0, hỗ trợ dấu tiếng Việt) từ `/public/fonts` | PASS E2E M3-33 (PDF chứa `Geist`, `/Type /Font`) |
| Bỏ cảnh báo "[CẢNH BÁO] mất dấu" trong PDF | PASS |

## E2E mới

| ID | Ca | Kết quả |
|---|---|---|
| M3-30 | Worker public HTTP 200 | PASS |
| M3-31 | Summary lọc theo kỳ | PASS |
| M3-32 | Excel preview map readings | PASS |
| M3-33 | PDF embed font Geist | PASS |

## Verdict

**PASS — merge `feat/m3-bugfix` → `main`.** Không deploy; email thật vẫn tắt.
