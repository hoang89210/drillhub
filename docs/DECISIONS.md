# DECISIONS — bản trong repo (để Nga đối chiếu)

> **Lịch sử (27/11/2026 17:10):** module khoan đã bỏ theo quyết định của anh Hoàng; code tương ứng đã gỡ ở M0
> (còn trong tag `phase-0` … `phase-1.1`). Các mục dưới đây về Excel khoan / IoT / cảnh báo khoan / báo cáo ngày **không còn hiệu lực**.
> Còn hiệu lực: phân quyền admin/manager/viewer (#1), email dry-run cho đến khi anh Hoàng duyệt (#9), các quy tắc bảo mật đăng nhập.
> Kế hoạch mới: `plan.md` (PR #4).

Nguồn gốc: `/workspace/shared/drillhub/DECISIONS.md` (lead Hoàng, mục 1–9, "Bổ sung 11:55", "Bổ sung 12:27").
File này ghi **cách code đã hiện thực** từng quyết định + 8 mặc định được lead duyệt lúc 12:07 (xác nhận lại 12:27).
Khi hai bên lệch nhau, file của lead thắng — báo Thọ để sửa code.

## 8 mặc định đã duyệt (12:07 / 12:27)

| # | Quyết định | Hiện thực | Cấu hình |
|---|---|---|---|
| 1 | Sheet `SoilLayers`, `SPT` **tuỳ chọn**; `Rigs`, `Boreholes`, `DrillSessions` bắt buộc | Thiếu sheet bắt buộc ⇒ từ chối cả file (422); thiếu sheet tuỳ chọn ⇒ bỏ qua | `src/lib/ingest/template.ts` (`required`) |
| 2 | Khoá trùng **trong cùng 1 file** ⇒ từ chối cả file (422), liệt kê số dòng cả hai | "… trùng khoá ở dòng 2 và dòng 12" | `src/lib/ingest/excel.ts` |
| 3 | IoT trùng `device_id + ts` ⇒ **giữ bản đầu**, bản sau tính là rejected, reason `duplicate` | Trong batch và so với DB (`ON CONFLICT (rig_id, ts) DO NOTHING`) | `src/lib/ingest/iot.ts`, `postgres.ts` |
| 4 | `ts` tối đa **+10 phút** tương lai, không trước **2020-01-01** | Ngoài khoảng ⇒ reading bị loại, lý do theo từng index | `src/lib/ingest/iot.ts` |
| 5 | VN2000 ⇒ **chỉ lưu raw + cảnh báo**, không chuyển đổi trong MVP | `raw_x/raw_y`, `location = NULL`, cảnh báo "VN2000 chưa chuyển đổi"; bản đồ liệt kê "chưa hiển thị" | Tham số Hà Nội cấu hình sẵn, **tắt**: `src/lib/config/vn2000.ts` (KTT 105°00′, múi 3°, k0 0.9999) |
| 6 | Ca 1 **06:00–18:00**, ca 2 **18:00–06:00** giờ Hà Nội | `ca` 1/2 trong DB; báo cáo ngày theo `REPORT_TZ` | `REPORT_TZ` (mặc định Asia/Ho_Chi_Minh ≡ Asia/Bangkok) |
| 7 | Email báo cáo ngày gồm cảnh báo **open + ack**, ghi rõ trạng thái | Cột trạng thái trong bảng cảnh báo | `src/lib/report/daily.ts` |
| 8 | `onboarding@resend.dev` chỉ gửi được tới email chủ tài khoản; gửi người ngoài cần **domain đã verify** (Sa) | Gửi thật chỉ khi `EMAIL_PROVIDER=resend` + `EMAIL_DRY_RUN=false` + có key | `docs/ENV.md` |

## Bổ sung 12:27 — trạng thái sửa (QA PR#2 của Nga)

| Mục | Trạng thái |
|---|---|
| IoT nhận 6 trạng thái `drilling|idle|moving|maintenance|down|offline`; down/offline tính là dừng máy cho luật "máy dừng" | Xong (`maintenance` = dừng có kế hoạch, không cảnh báo) |
| (1) Preview ghi Postgres thật cho import/alert/IoT/báo cáo | Xong — `DATA_SOURCE=postgres` dùng adapter `src/lib/data/postgres.ts`; DB lỗi ⇒ 503 `DB_NOT_READY`, không bao giờ "giả thành công" |
| (2) 0003 đổi thứ tự role | Xong cho cài mới: DROP CHECK cũ → UPDATE engineer→manager → ADD CHECK mới (CHECK cũ không cho phép 'manager' nên phải bỏ trước); bọc transaction; pre-check trùng khoá. Thay đổi tiếp theo nằm ở **0004** |
| (3) Simulator chỉ cho rig demo | Xong — chỉ rig do seed tạo (KD-01…KD-05) của project `is_demo` |
| (4) Tắt luật ⇒ tự resolve cảnh báo open/ack của luật đó | Xong — `resolved_by = 'rule_disabled'`; chạy ngay khi lưu luật và mỗi lần evaluate |
| (5) Rate limit login trong DB; `/api/health/db` công khai chỉ ok/fail; logout vô hiệu session phía server | Xong — `drill.login_attempt`, `drill.revoked_session` (0004) |

## Các quyết định khác đã khoá (tóm tắt)
Role admin/manager/viewer (#1) · template Excel (#2, `docs/EXCEL_TEMPLATE.md`) · import từng dòng + dry-run (#3) ·
UPSERT theo khoá (#4) · SPT N 0–100, R/50-15cm ⇒ 50 + refusal (#5) · chậm tiến độ theo hố + cộng dồn, planned ≥ 5 m (#6) ·
đánh giá cảnh báo sau import/ingest/cron/lazy (#7) · IoT contract (#8, 6 trạng thái) · email dry-run mặc định (#9) ·
ngưỡng 11:55: dừng > 2 h, core < 85 %, RQD < 25 % (info), IoT im lặng > 15 phút khi drilling, chậm > 20 %, vượt sâu > 0,5 m, geofence > 200 m — so sánh **strict**.
