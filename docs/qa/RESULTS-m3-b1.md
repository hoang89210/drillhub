# RESULTS M3 batch 1 — Tài khoản thật + scope dự án + cổng TVGS/CĐT

> 28/11/2026 · Nhánh `feat/m3-batch1` · **Không deploy Vercel** · local `supabase start` + dev server.

## Gate

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | PASS (đã bỏ 2 unused import) |
| `next build` | PASS (`/portal`, `/access`, `/api/monitor/users|members|portal`) |
| Migration 0008 apply | PASS → **28** bảng `monitor` |
| E2E local (M1+M2+M3) | **34/34 PASS** |

## E2E M3

| ID | Ca | Kết quả |
|---|---|---|
| M3-01 | `/portal` render | PASS |
| M3-02 | `/access` render | PASS |
| M3-03 | Tạo user thật `drill.app_user` (scrypt) | PASS |
| M3-04 | Cấp `project_member` | PASS |
| M3-05 | List members | PASS |
| M3-06 | Login bằng app_user | PASS |
| M3-07 | Portal chỉ thấy project được gán | PASS |
| M3-08 | Summary project được gán → 200 | PASS |
| M3-09 | Summary project khác → **403** | PASS |
| M3-10 | Report project khác → **403** | PASS |
| M3-11 | Viewer không tạo user → **403** | PASS |

## Fix trong lúc test

| Issue | Fix |
|---|---|
| Unused imports portal/summary | Gỡ |
| Viewer list all projects via `/api/monitor/projects` | Filter theo `accessibleProjectIds` |

## Verdict

**PASS — merge `feat/m3-batch1` → `main`.** Email thật vẫn tắt. Không deploy.

Lệnh: `npm run test:e2e-local` (cần `DATABASE_URL`, `PILOT_XLSX_PATH`, dev server + migration 0008).
