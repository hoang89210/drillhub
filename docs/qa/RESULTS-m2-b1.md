# RESULTS M2 batch 1 — Nhập tay + nhiều dự án

> 27/11/2026 · Không deploy Vercel; local `supabase start` + dev server.  
> Phạm vi: M2-T1 form nhập tay 9 loại đo; M2-T2 nhiều dự án (list/create/switch).

| Ca | Kết quả |
|---|---|
| Unit `buildManualEntryPlan` (SYNTHETIC) | PASS |
| `tsc --noEmit` / `lint` / `next build` | PASS |
| E2E local tổng | **14/14 PASS** |

## E2E local bổ sung

| ID | Ca | Kết quả |
|---|---|---|
| M2-01 | `GET /api/monitor/projects` | PASS |
| M2-02 | `POST /api/monitor/projects` tạo dự án | PASS |
| M2-03 | `/entry?projectId=…` render | PASS |
| M2-04 | `POST /api/monitor/measurements` (lún M1, CK99) | PASS — 7 statement, derived + audit |

Các ca M1 (E-00…E-09) vẫn 10/10 PASS trong cùng lần chạy.

## Chưa làm ở M2 batch sau

- Ảnh vết nứt + nhập offline trên điện thoại.
- Profile inclinometer theo độ sâu từ file đầu đo.
- File toàn đạc / HHMAPS; ổn định mốc cơ sở (`control_point_value`, `leveling_obs`).
- Máy đo & hiệu chuẩn (`equipment`).

Lệnh: `npm run test:e2e-local` (cần `DATABASE_URL`, `PILOT_XLSX_PATH`, dev server).
