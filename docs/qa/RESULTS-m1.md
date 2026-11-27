# RESULTS M1 QA — 27/11/2026

> Runner: `node`/`tsx` + `scripts/qa-run-m1.mts` (standalone).  
> Lý do không dùng `vitest` lần này: Windows **Application Control (WDAC)** chặn load `rolldown-binding.win32-x64-msvc.node` → vitest không start. Không phải lỗi code ứng dụng.  
> Pilot file: local `PILOT_XLSX_PATH` (không commit).  
> Nhánh: `feat/qa-m1-testplan` (T1 schema + T2–T9).

---

## 1. Kết quả assertion

| Nhóm | Pass | Fail |
|---|---:|---:|
| Unit (Δ, lún, ngưỡng, schema, PDF) | 10 | 0 |
| Golden G-01…G-08 | 20 | 0 |
| **Tổng** | **31** | **0** |

### Chi tiết golden (pilot workbook)

| ID | Kết quả | Ghi chú |
|---|---|---|
| G-01 | PASS | 11 type nguồn + skip 7.1, `unmatched=[]` |
| G-02 | PASS | Có `DATE_IN_NUMBER_CELL` (probe: 114 ô Date trên cột số INC) |
| G-03 | PASS | matches > 0 và mismatches > 0 (công thức Excel trỏ nhầm) |
| G-04 NT-5 | PASS | Engine = Excel cache ≤0,5 mm; giá trị tháng 7 gần **82,0 mm** ≤1,0 mm |
| G-05 INC-01 | PASS | 31/07/2026: **94,29 mm** @ **−0,5 m** (báo cáo ghi âm — khác dấu, không fail abs) |
| G-06 M9/D9 | PASS | 31/07/2026: **−8,78 mm** (engine/cache) |
| G-07 | PASS | Import plan có rows + derived, SQL không placeholder |
| G-08 | PASS | (gộp G-03) engine không copy lỗi dòng Excel |

### Typecheck

| Lệnh | Kết quả |
|---|---|
| `npx tsc --noEmit` | PASS (0 errors) |

---

## 2. E2E local (QA-3) — **10/10 PASS**

Chạy trên `supabase start` (Docker local) + `npm run dev -- --port 3100`, file pilot qua `PILOT_XLSX_PATH`, không deploy Vercel.

| ID | Kết quả |
|---|---|
| E-00 dev server up | PASS |
| E-01 login admin | PASS |
| E-02 import workbook (4.321 dòng, 20.353 derived) | PASS |
| E-03 summary (301 điểm, 762 cảnh báo mở) | PASS |
| E-04 dashboard render | PASS |
| E-07 ack + resolve alert | PASS |
| E-08 report PDF | PASS |
| E-09 viewer không import (403) | PASS |
| E-09 bad import rejected (400) | PASS |

Lệnh: `npm run test:e2e-local` (cần `DATABASE_URL`, `PILOT_XLSX_PATH`, dev server chạy).

### Bug E2E đã phát hiện và sửa (đều là S1/S2)

| Bug | Triệu chứng | Fix |
|---|---|---|
| `unique(...coalesce...)` inline | Postgres 42601, migration không apply | Đổi thành `CREATE UNIQUE INDEX` |
| `import_batch` thiếu unique `(project_id, sha256)` | Upsert import lỗi | Thêm unique index |
| `derived_cycle` thiếu `created_by` | Import 500 | Thêm cột |
| `expand()` không chèn subquery `$C`/`$I` | Param type error / uuid error | Sửa helper expansion |
| `batchId` random khi re-import | FK `survey_cycle` sai | UUID ổn định theo project+sha |
| `notification_log` FK sau `ON CONFLICT DO NOTHING` | Import lại 500 | `DO UPDATE ... RETURNING id` |
| Ngưỡng lưu unit `mm` cứng | Ngưỡng nghiêng sai đơn vị | Dùng `t.unit` từ profile |
| Tên ngưỡng `vector_xy` vs `vector_xy_mm` | Không sinh cảnh báo | Chuẩn hóa tên đại lượng |
| `condition: {}` bị coi là có điều kiện | Mọi alert bị bỏ | Coi object rỗng là unconditional |
| `DEMO_USERS_JSON` chứa `$` trong `.env.local` | Login local 401 (dotenv expand) | Set env trực tiếp khi chạy server |

**E2E production/preview vẫn BLOCKED** (chưa backup/áp migration, chưa bypass) — theo đúng lựa chọn "chưa deploy".

---

## 3. Backlog severity

| ID | Severity | Mô tả | Ảnh hưởng merge |
|---|---|---|---|
| QA-ENV-1 | S3 | WDAC chặn rolldown native → `vitest` local fail; workaround `scripts/qa-run-m1.mts` | Không chặn (không sai nghiệp vụ) |
| QA-E2E-1 | S2 (môi trường) | Chưa E2E preview/DB | **Chặn tag `m1` / phát hành** cho đến khi E-01…E-08 xanh trên preview |
| QA-SIGN-1 | S4 / open Q | INC báo cáo dấu âm vs Excel dương | Không chặn; cần khách chốt A4 |
| QA-THR-1 | S2 (nghiệp vụ mở) | Ngưỡng tường vây 40/66/133,5 vs 70/100/140 chưa chốt | Không hard-code — OK thiết kế; chặn “đúng cảnh báo trang 41” đến khi chốt |

**Không tìm thấy S1 sai số liệu** trên golden NT-5 / INC-01 / M9 trong dung sai.

---

## 4. Verdict (QA-5)

| Hạng mục | Verdict |
|---|---|
| Code M1 (T1–T9) unit + golden số liệu | **PASS — sẵn sàng lead review / merge theo stack nhánh** |
| Tag `m1` / phát hành phase cho khách | **HOLD** — thiếu E2E (QA-E2E-1) + chốt ngưỡng tường vây + chạy song song 1–2 chu kỳ (T9/T10) |
| Production migration 0006 | **HOLD** — Sa + anh Hoàng duyệt + backup |

### Khuyến nghị lead
1. Merge stack `feat/t1` → `t2`…→ `t9` (hoặc PR gộp từ `feat/qa-m1-testplan`) sau khi review diff.  
2. Sa: backup + áp 0006 trên preview DB (hoặc DB riêng), cấp preview bypass cho E2E.  
3. Nga (hoặc model QA): chạy lại E-01…E-08 trên preview, cập nhật RESULTS.  
4. Chốt ngưỡng tường vây với khách trước khi bật cảnh báo “đúng trang 41”.

---

## 5. Lệnh tái hiện

```powershell
$env:PILOT_XLSX_PATH="C:\path\to\Monitoring-results.xlsx"
# stub server-only only if needed for tsx CJS path:
# (qa-run documents WDAC workaround)
npx tsx scripts/qa-run-m1.mts
npx tsc --noEmit
```
