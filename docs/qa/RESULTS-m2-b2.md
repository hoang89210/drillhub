# RESULTS M2 batch 2 — Ảnh / offline / INC profile / file máy / HHMAPS

> 27/11/2026 · Nhánh `feat/m2-batch2` · **Không deploy Vercel** · local `supabase start` + dev server.

## Gate

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | PASS (sau sửa 2 lint error UI) |
| `next build` | PASS (routes mới: attachments, equipment, files, incl-profiles, leveling, /entry/field) |
| Migration 0007 apply (`supabase db reset`) | PASS — **27** bảng `monitor` |
| Golden M1 (`qa-run-m1.mts`) | PASS 31/31 |
| E2E local (M1 + M2-b1 + M2-b2) | **23/23 PASS** |

## Unit / smoke

| Ca | Kết quả |
|---|---|
| INC profile không scale → 0 derived | PASS |
| INC profile có `scalePerUnit=0.5` → derived > 0 | PASS |
| Offline queue enqueue/remove/replay | PASS (tsx smoke) |
| Schema 0007: attachment / leveling_obs / control_point_value | PASS |

## E2E local batch 2

| ID | Ca | Kết quả |
|---|---|---|
| M2-10 | `/entry/field` render | PASS |
| M2-11 | INC profile raw, **không** tự bịa scale | PASS derived=0 |
| M2-12 | INC profile + scale → 2 cực trị | PASS |
| M2-13 | Upload ảnh vết nứt PNG 1×1 | PASS |
| M2-14 | List attachment | PASS n=1 |
| M2-15 | Tạo equipment | PASS |
| M2-16 | List equipment | PASS |
| M2-17 | Leveling HHMAPS (obs + control_point_value) | PASS |
| M2-18 | CSV settlement import | PASS rows=1 |

Các ca M1 (E-00…E-09) + M2-b1 (M2-01…M2-04) vẫn PASS trong cùng lần chạy.

## Lint/dev fixes trong lúc test

| Issue | Fix |
|---|---|
| `ManualReading` import sai từ `server.ts` | Import từ `manualEntry.ts` |
| `react-hooks/set-state-in-effect` trên FieldTools / ManualEntryForm | Fetch async / `queueMicrotask` |
| `m0.structure` + `qa-run-m1` còn expect chỉ 0006 | Thêm 0007 vào danh sách migration |
| `test-migrations.sh` | Gồm 0007, expect 27 bảng |

## Verdict

**PASS — sẵn sàng merge `feat/m2-batch2` → `main`.** Không deploy. Tag `m2` chưa tạo (còn batch sau nếu cần).

Lệnh: `npm run test:e2e-local` (cần `DATABASE_URL`, `PILOT_XLSX_PATH`, dev server + migration 0007).
