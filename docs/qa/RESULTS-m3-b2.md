# RESULTS M3 batch 2 — Phát hành báo cáo + gửi email dry-run

> 28/11/2026 · Nhánh `feat/m3-batch2` · **Không deploy Vercel** · local `supabase start` + dev server.

## Gate

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` | PASS (sửa mode `dryrun`) |
| `npm run lint` | PASS (unused imports + setState-in-effect) |
| `next build` | PASS (`/reports`, `/api/monitor/reports`, `/[id]`, `/[id]/send`) |
| Migration | Không thêm migration mới (dùng `report_export` / `notification_log` sẵn) |
| E2E local (M1+M2+M3) | **42/42 PASS** |

## E2E M3 batch 2

| ID | Ca | Kết quả |
|---|---|---|
| M3-20 | `/reports` render | PASS |
| M3-21 | Phát hành PDF → `issued`, mode=`dryrun` | PASS |
| M3-22 | Phát hành lại → id mới, bản cũ superseded | PASS |
| M3-23 | List chỉ `issued` | PASS n=1 |
| M3-24 | Download PDF `%PDF-` | PASS |
| M3-25 | Viewer tải report project được gán | PASS |
| M3-26 | Gửi dry-run → notification_log, **không** Resend thật | PASS sent≥1 mode=dryrun |
| M3-27 | Viewer không gửi → **403** | PASS |

M1 + M2 + M3-b1 vẫn PASS trong cùng lần chạy.

## Fix trong lúc test

| Issue | Fix |
|---|---|
| `IssuedReport.mode` type `"draft"\|"resend"` vs `emailConfig().mode` | Đổi thành `"dryrun"\|"resend"` |
| Unused imports reports routes | Gỡ |
| `setState` sync trong effect ReportsPanel | Fetch async + cancel |
| Attachment re-upload 500 (`attachment_pkey`) khi `cycle_id` NULL | `ON CONFLICT (id)` + id deterministic gồm instrument/cycle |

## Verdict

**PASS — merge `feat/m3-batch2` → `main`.** Email thật vẫn tắt (`EMAIL_DRY_RUN`). Không deploy.

Lệnh: `npm run test:e2e-local` (cần `DATABASE_URL`, `PILOT_XLSX_PATH`, dev server).
