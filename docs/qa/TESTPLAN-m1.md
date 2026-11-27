# TESTPLAN M1 — DrillHub Quan trắc (TGKT Miền Bắc)

> Phiên bản: 27/11/2026 · QA · Phạm vi: MVP M1 (T1–T9).  
> **Không** chứa file Excel/PDF khách hay số thô vào Git. Golden chạy khi có `PILOT_XLSX_PATH`.  
> Tiêu chí severity: **S1** sai số liệu / mất dữ liệu / lộ secret → chặn merge; **S2** sai chức năng chính / sai báo cáo → chặn phát hành phase; **S3** lỗi phụ có workaround; **S4** UI/văn bản.

---

## 1. Phạm vi

| Trong phạm vi M1 | Ngoài phạm vi |
|---|---|
| Schema `monitor` 0006 (24 bảng, không `reading`) | Module khoan / IoT rig |
| Engine Δ (gốc theo điểm, kỳ trước theo mã), vector, lún, nghiêng, nước, nứt, INC tóm tắt | Profile inclinometer thô (M2) |
| Importer 12 sheet (bỏ 7.1) | Form nhập tay / offline mobile (M2) |
| Import plan + transaction + recalculate | Áp migration production (Sa + lead) |
| Ngưỡng 3 cấp + alert dry-run | Email thật (Resend domain) |
| Dashboard map vệ tinh + ECharts | Vector 3D, phủ mặt bằng khách (M2) |
| Báo cáo I–V PDF | Word, OCR phụ lục |
| API import / thresholds / ack-resolve | Cổng TVGS multi-project (M3) |

**Nhánh QA tham chiếu:** `feat/qa-m1-testplan` (gộp T1 schema + T2–T9 code).  
**Môi trường unit/golden:** local Node 20+, `DATA_SOURCE=memory` (không cần DB).  
**Môi trường E2E DB:** Postgres 17 local hoặc Vercel preview + Supabase (cần Sa bypass + migration).

---

## 2. Dữ liệu test

| Loại | Nguồn | Ghi chú |
|---|---|---|
| Synthetic | `tests/helpers/syntheticWorkbook.ts`, `syntheticOtherSheets.ts`, `tests/fixtures/synthetic/` | Gắn nhãn SYNTHETIC; không phải số khách |
| Pilot golden | File Excel khách trên máy QA, path qua env `PILOT_XLSX_PATH` | **Không commit** |
| Báo cáo tháng 7 | Số đối chiếu công khai trong plan (trang 41): NT-5 ≈ 82 mm; INC-01 −94,29 mm @ −0,5 m; D9/M9 −8,78 mm | Dung sai dưới đây |

---

## 3. Ma trận ca kiểm thử

### 3.1 Unit / structure (luôn chạy trong `gate.sh`)

| ID | Ca | Kỳ vọng | Severity nếu fail |
|---|---|---|---|
| U-01 | `m0.structure` — không còn drill routes/tables | Pass | S1 |
| U-02 | `monitor.schema` — 24 bảng, không `reading`, RLS | Pass | S1 |
| U-03 | Engine Δ: gốc theo điểm, bỏ obstructed | Pass | S1 |
| U-04 | Engine lún: ΔH mm, rate mm/tháng, không bịa 120000 | Pass | S1 |
| U-05 | Importer position 1/3/11 synthetic | Pass | S2 |
| U-06 | Importer INC date-cell → `invalid` | Pass | S1 |
| U-07 | Importer 4–10 + skip 7.1 | Pass | S2 |
| U-08 | Import plan: placeholder-free SQL, đủ lớp | Pass | S2 |
| U-09 | Threshold 3 cấp + unit cm→mm + valid_from/to | Pass | S1 |
| U-10 | Report I–V + PDF `%PDF-` | Pass | S2 |
| U-11 | VN-2000 → WGS84 | Pass | S3 |
| U-12 | Upload guard 4 MB / magic bytes | Pass | S1 |

### 3.2 Golden (chỉ khi `PILOT_XLSX_PATH`)

| ID | Ca | Kỳ vọng | Dung sai | Severity |
|---|---|---|---|---|
| G-01 | Dispatcher 11 sheet nguồn + skip 7.1 | `unmatched=[]`, đủ typeCode | — | S2 |
| G-02 | INC ô ngày | ≥ 1 `DATE_IN_NUMBER_CELL`; đếm ô Date trên cột số ≈ 114 | — | S1 |
| G-03 | Vector đỉnh tường: engine vs Excel cached | `matches > 0` **và** `mismatches > 0` (công thức trỏ nhầm) | 0,5 mm | S1 |
| G-04 | **NT-5** vector gần chu kỳ báo cáo tháng 7 | Code tính ≈ **82,0 mm** (Excel ~81,0–83,6 tùy CK) | **0,5 mm** so với số cached Excel cùng chu kỳ; so với 82,0 mm báo cáo cho phép **1,0 mm** (làm tròn/phiên bản) | S1 |
| G-05 | **INC-01** CK chung 31/07/2026 | Excel: **94,29 mm** hướng A @ **−0,5 m**; báo cáo ghi **−94,29** (khác dấu — ghi nhận, không fail nếu abs khớp) | abs 0,01 mm | S1 |
| G-06 | **M9** (D9) lún Δ gốc CK ~31/07/2026 | Excel cached ≈ **−8,78 mm** | 0,05 mm | S1 |
| G-07 | Import plan từ workbook thật | `rowsTotal>0`, `derivedRows>0`, không placeholder `$P/$C` | — | S2 |
| G-08 | Công thức Excel trỏ nhầm | Hệ thống **không** copy lỗi: mismatch được đếm; engine theo mã điểm | — | S1 |

### 3.3 Import matrix (synthetic + guard)

| ID | Ca | Kỳ vọng |
|---|---|---|
| I-01 | File .xlsx hợp lệ synthetic | parse ok |
| I-02 | File > 4 MB | 413 FILE_TOO_LARGE |
| I-03 | Không phải xlsx / zip-bomb | guard reject |
| I-04 | Ô INC là Date | `invalid` + issue |
| I-05 | Số lặp kỳ trước | issue `REPEATED_VALUES` |
| I-06 | Ghi chú Vướng | status `obstructed` |
| I-07 | Sheet 7.1 | `skipped`, không import |

### 3.4 E2E (preview / local Postgres)

| ID | Bước | Kỳ vọng | Điều kiện |
|---|---|---|---|
| E-01 | Đăng nhập | 200, session cookie | Auth tables + DEMO_USERS |
| E-02 | POST `/api/monitor/import` workbook pilot | 200, summary rows | Migration 0006 applied, project seed |
| E-03 | GET `/api/monitor/summary` | points + series + counts | Sau E-02 |
| E-04 | Mở `/dashboard` | map + chart render | Browser |
| E-05 | POST thresholds (có `source`) | 200, audit | role admin |
| E-06 | Cảnh báo sau import (nếu vượt) | `alert_event` open + notification dry_run | Ngưỡng đã cấu hình |
| E-07 | Ack/resolve alert | status đổi + audit | manager/admin |
| E-08 | GET `/api/monitor/report` | `Content-Type: application/pdf`, body `%PDF-` | — |
| E-09 | Viewer không POST import | 403 | role viewer |

**Chặn E2E hiện tại (ghi rõ):**  
- Production/preview dùng chung DB; migration 0006 **chưa** được Sa áp (chờ lead duyệt).  
- Vercel preview bypass = 0 (cần Sa cấp khi E2E).  
- Chưa có seed project trên DB shared.  
→ E2E full **BLOCKED** đến khi lead + Sa sẵn sàng; QA chạy thay bằng unit+golden local.

---

## 4. Tiêu chí qua / rớt phase M1

**PASS phase (code-ready cho lead merge):**
1. `npx tsc --noEmit` + lint + `vitest` (không PILOT) xanh.
2. Golden G-01…G-08 xanh khi set `PILOT_XLSX_PATH`.
3. Không S1/S2 còn mở trong backlog QA dưới đây.
4. TESTPLAN + RESULTS có trong `docs/qa/`.

**FAIL / không tag `m1`:**
- Sai NT-5 / INC-01 / M9 ngoài dung sai (S1).
- Importer im lặng parse ô Date thành số (S1).
- Hard-code ngưỡng tường vây một bộ duy nhất (S2 thiết kế).
- File khách trong Git (S1).

---

## 5. Cách chạy

```bash
# Unit (không cần file khách)
npm test

# Golden + unit
set PILOT_XLSX_PATH=C:\path\to\Monitoring-results.xlsx   # Windows
# export PILOT_XLSX_PATH=/path/to/file.xlsx               # Unix
npx vitest run

# Gate đầy đủ (bash)
bash scripts/gate.sh
```

Probe local (không commit output): `node scripts/qa-probe-pilot.mjs "$PILOT_XLSX_PATH"`.

---

## 6. Checklist QA-1 → QA-5

| # | Việc | Trạng thái |
|---|---|---|
| QA-1 | Viết TESTPLAN-m1.md | **Done** (file này) |
| QA-2 | Golden Δ + lún + INC (G-01…G-08) | Xem `RESULTS-m1.md` |
| QA-3 | E2E preview | **Blocked** (migration + bypass) — checklist E-01…E-09 sẵn |
| QA-4 | Báo trước khi test / đã chuyển model QA | Done (user chuyển model) |
| QA-5 | Duyệt phase: verdict + S1/S2 | Xem `RESULTS-m1.md` §Verdict |
