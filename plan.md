# DrillHub — kế hoạch tổng (master plan)

> Nguồn: `/workspace/shared/drillhub/PLAN.md`, `DECISIONS.md` (lead Hoàng, đến "Bổ sung 12:27"), và trang đề xuất
> https://cursor.com/canvas/store-84011c76-035f-4cd6-9e18-729855ddebbf/0af7c7ec-b0fd-445c-8702-ac4b57f52bcc .
> Cập nhật file này mỗi khi kết thúc một phase (kèm git tag có chú thích `phase-N`). Merge vào `main` cần anh Hoàng duyệt.

## 1. Mục tiêu sản phẩm
Thay việc nhân sự nhặt số từ nhiều file Excel + DB IoT của đơn vị cấp máy để làm báo cáo gửi tổng thầu EPC
bằng một luồng tự động: **Excel/IoT → Postgres → dashboard + cảnh báo + báo cáo ngày**, giao diện tiếng Việt,
phong cách "bản đồ lớn + KPI + bảng + biểu đồ" (tham khảo MissionOS của Maxwell GeoSystems).
Pilot: 1 công ty, 1 dự án. Chưa có dữ liệu thật ⇒ dùng **DỮ LIỆU GIẢ LẬP** (tuyến Metro số 5 Hà Nội, `project.is_demo=true`,
banner trên mọi trang); lớp ingest tách biệt để thay bằng dữ liệu thật mà không đổi giao diện.

Đội: Hoàng (lead, duyệt merge) · Thọ (dev) · Nga (QA) · Sa (ops: Supabase, Vercel, env).

## 2. Các phase

| Phase | Trọng tâm | Trạng thái | Git tag |
|---|---|---|---|
| 0 | Excel + dashboard + cảnh báo + báo cáo ngày | **Xong** (27/11/2026) | `phase-0` |
| 1 | IoT + bản đồ vệ tinh + geofence + trang máy khoan | **Xong** (27/11/2026; Nga GO phase-1.1, IoT preview 116 case / 0 fail) | `phase-1`, `phase-1.1` |
| 1.5 | Quản trị nguồn dữ liệu (admin): thiết bị IoT + khoá API, ánh xạ cột Excel, lịch sử nhập; test-data; sửa P1 của Nga | **Xong code** (27/11/2026; chờ Sa áp dụng 0005, Nga test lại) | `phase-1.5` |
| 2 | Địa kỹ thuật: log hố khoan, AGS4, mặt cắt / địa tầng 3D | Chưa bắt đầu | `phase-2` |
| 3 | SaaS nhiều khách, app hiện trường, AI tóm tắt | Chưa bắt đầu | `phase-3` |

### Phase 0 — Excel + dashboard + cảnh báo + báo cáo ngày — **XONG**
Phạm vi:
- Nhập Excel (.xlsx, `exceljs`): 1 file nhiều sheet (Rigs, Boreholes, DrillSessions bắt buộc; SoilLayers, SPT tuỳ chọn),
  kiểm tra trước (dry-run), báo lỗi theo dòng/cột/lý do, dòng đúng được nhập, sai cấu trúc hoặc trùng khoá trong file ⇒ từ chối cả file (422).
  Nhập lại = UPSERT theo khoá (không tạo trùng). Mẫu: `samples/`, đặc tả: `docs/EXCEL_TEMPLATE.md`.
- Dashboard: mét khoan thực tế vs kế hoạch, hố xong/đang/chưa, năng suất theo máy, downtime theo lý do, core recovery/RQD, địa tầng + SPT từng hố.
- 8 luật cảnh báo cấu hình được (chậm tiến độ, máy dừng, core recovery thấp, RQD thấp, SPT bất thường, vượt độ sâu thiết kế,
  mất IoT, ra ngoài geofence), dedupe theo khoá, open → ack → resolved, tắt luật ⇒ tự đóng cảnh báo.
- Báo cáo ngày: trang + email HTML + CSV, 18:00 Asia/Bangkok qua Vercel Cron, nút "Gửi thử"; mặc định dry-run.
- Đăng nhập + phân quyền admin/manager/viewer, tài khoản demo; Postgres thật trên preview (`DATA_SOURCE=postgres`), migrations 0001–0004 (0005 ở Phase 1.5).
Tiêu chí xong (MVP): preview chạy với dữ liệu giả lập + tài khoản demo; unit test logic cảnh báo + parser Excel xanh; Nga test E2E;
các lỗi QA PR#2 ưu tiên ("Bổ sung 12:27") đã sửa. Tiêu chí kinh doanh (đề xuất): EPC nhận báo cáo ngày tự động 2 tuần liên tục không ai sửa tay.

### Phase 1 — IoT + bản đồ vệ tinh + geofence + trang máy khoan — **XONG**
Phạm vi:
- IoT: endpoint `POST /api/iot/ingest` (x-api-key, ≤ 500 reading/batch, 6 trạng thái), simulator cho rig demo, adapter để nối DB/API thật
  của đơn vị cấp máy (ưu tiên read-replica/API; MQTT/Mosquitto nếu máy có gateway).
- Bản đồ vệ tinh (MapLibre + Esri World Imagery, có ghi nguồn; nền OSM dự phòng): vị trí máy live theo màu trạng thái, vệt di chuyển, hố khoan, ranh giới dự án.
- Geofence: máy ra ngoài ranh > B m (mặc định 200 m, strict) ⇒ cảnh báo critical + đánh dấu trên bản đồ.
- Trang máy khoan: hiệu suất sử dụng, timeline trạng thái, biểu đồ ROP/độ sâu/mô-men/áp lực theo thời gian, ca khoan, cảnh báo + nút xác nhận (ack).
Tiêu chí xong: số liệu máy trong báo cáo ngày khớp IoT không cần copy tay; Nga chạy hết các case IoT E2E trên preview (Postgres thật).
Đã giao (tag `phase-1`):
- `/map`: vệ tinh Esri + nhãn, nền OSM, máy live theo màu trạng thái, vệt 6 giờ, hố theo trạng thái, ranh giới + cảnh báo geofence, danh sách máy.
- Dashboard: bản đồ thu nhỏ, KPI có thanh tiến độ, "Máy đang khoan", cảnh báo chưa đóng xếp theo mức độ, tự làm mới 60 s.
- Geofence strict > 200 m (cấu hình theo luật), huy hiệu "Ngoài vùng … m" trên bản đồ, danh sách và trang máy.
- `/rigs` + `/rigs/[mã]`: KPI 7 ngày/luỹ kế, timeline trạng thái 6/24/48 giờ (khoảng trống > 30 phút = không có dữ liệu),
  chuỗi thời gian IoT độ sâu/ROP + mô-men/áp lực/vòng quay, mét & giờ chạy/dừng 14 ngày, bản đồ nhỏ, cảnh báo + nút Xác nhận/Đóng, ca khoan.
- `POST /api/alerts/ack` + nút xác nhận ở trang cảnh báo và trang máy; đánh giá lại không mở trùng cảnh báo đã ack.
- Postgres adapter chạy đủ (import, cảnh báo, IoT, phiên đăng nhập, giới hạn đăng nhập); integration test chạy trong gate khi có PG cục bộ.
- Bộ case IoT của Nga: 112 case, 0 FAIL trên PG cục bộ — `docs/qa/iot-cases-local-pg.md`.
Kết quả: Nga GO `phase-0.2` + `phase-1.1`; IoT trên preview 116 case, 0 FAIL (sau khi Sa áp dụng 0004).

### Phase 1.5 — Quản trị nguồn dữ liệu (admin) — **XONG CODE, chờ 0005 + Nga test lại**
Nhánh `feat/admin-data-sources`; PR #1 và #2 đã được anh Hoàng merge vào `main` (27/11 16:31–16:32) ⇒ nhánh đã merge `main`, PR vào `main`.
Phạm vi đã giao:
- Trang `/admin/data-sources` (chỉ admin: viewer/manager 403, chưa đăng nhập ⇒ chuyển `/login` / API 401), 2 tab `?tab=iot|excel`.
- Tab IoT: thiết bị/gateway gắn máy khoan, trạng thái 6 loại + lần cuối nhận tín hiệu; tạo/thu hồi **khoá API theo thiết bị**
  (hiện plaintext 1 lần, DB chỉ lưu hash, không log); ingest nhận khoá thiết bị song song `INGEST_API_KEY`; ví dụ curl/JSON (khoá giả);
  ánh xạ trường + đơn vị (ft, ft/h, N·m, psi, …); ngưỡng mất tín hiệu theo thiết bị (mặc định 15 phút, dùng cho luật IoT im lặng);
  nút "Kiểm tra (không ghi)" / "Gửi bản ghi thử".
- Tab Excel: tải file mẫu, tải lên ⇒ ánh xạ sheet/cột (gợi ý tự động, lưu mẫu ánh xạ theo tên) ⇒ xem trước + kiểm tra (lỗi từng dòng, trùng)
  ⇒ xác nhận nhập; lịch sử nhập (người, giờ, OK/lỗi, tải lại file gốc lưu bytea ≤ 4 MB). Dùng exceljs.
- Migration **0005** (4 bảng: `iot_device`, `iot_api_key`, `import_mapping_profile`, `import_file`; GRANT drill_app, RLS ENABLE+FORCE,
  policy `drill_app_all`, idempotent). Chưa áp dụng ⇒ trang hiện banner, đọc dùng mặc định, ghi trả 503 `MIGRATION_PENDING`, nhập Excel vẫn chạy.
- `test-data/`: file thô giả lập Metro L5 (Excel hố khoan/core log, ca khoan; IoT CSV/JSON, payload định dạng nhà cung cấp; geofence GeoJSON) + README.
- P1 của Nga: (a) `GET /api/alerts?status=ack` lọc đúng (+ open/resolved/active/all, sai ⇒ 400); (b) b18 `issues[]` liệt kê cả 2 dòng của cặp trùng;
  (c) giới hạn theo IP (lần sai thứ 11 từ 1 IP, khác email ⇒ 429) — logic đúng, thêm test.
Còn lại: Sa áp dụng 0005 trên Supabase; Nga test lại trên preview; merge cần anh Hoàng duyệt.

### Phase 2 — Địa kỹ thuật — CHƯA BẮT ĐẦU
Phạm vi: log hố khoan số hoá (lớp đất, mô tả, SPT N, mẫu, mực nước, core/RQD), strip log PDF, nhập/xuất **AGS4** (python-ags4),
mặt cắt 2D nối nhiều hố, bản đồ phân bố N-SPT, mô hình địa tầng 3D thử nghiệm (GemPy/PyVista), QA/QC theo TCVN 9351:2012 / 9363:2012,
chuyển đổi VN-2000 ↔ WGS84 bằng PROJ (tham số Hà Nội đã cấu hình sẵn, đang tắt).
Tiêu chí xong: xuất được log hố khoan PDF và file AGS4 hợp lệ từ dữ liệu hệ thống.

### Phase 3 — SaaS — CHƯA BẮT ĐẦU
Phạm vi: multi-tenant (mỗi công ty một tenant; vai trò nhà thầu/EPC/chủ đầu tư/tư vấn), app hiện trường PWA offline + ảnh mẫu lõi có GPS,
**AI**: tóm tắt báo cáo ngày bằng LLM, hỏi đáp trên dữ liệu dự án, gợi ý nguyên nhân chậm tiến độ; cổng chia sẻ EPC/CĐT, nhật ký sự kiện,
billing, onboarding bằng mẫu Excel chuẩn.
Tiêu chí xong: công ty thứ 2–3 tự onboard bằng mẫu chuẩn.

## 3. Kiến trúc & tech stack
- **Web/API**: Next.js 16 (App Router, TypeScript), Tailwind; route handlers cho import, ingest, cron, báo cáo. Deploy **Vercel** (preview sau Vercel Authentication; production chỉ sau khi Hoàng duyệt merge).
- **DB**: Supabase Postgres 17 + PostGIS 3.3 (schema `drill`, role `drill_app` qua pooler, RLS bật + FORCE, policy `drill_app_all`, không grant anon/authenticated; không đụng bảng `amc_*`).
- **Lớp dữ liệu**: interface `DrillRepository` — `MemoryRepository` (giả lập, chạy không cần DB) và `PostgresRepository` (`DATA_SOURCE=postgres`; DB lỗi ⇒ 503, không giả thành công).
- **Bản đồ**: MapLibre GL + Esri World Imagery (attribution) / OSM. **Biểu đồ**: ECharts. **Excel**: exceljs (không dùng gói `xlsx` npm cũ có CVE).
- **Email**: Resend (dry-run mặc định; gửi người ngoài cần domain verify). **Cron**: Vercel Cron (`/api/cron/daily-report`, `/api/cron/iot-tick`, `/api/cron/evaluate`, Bearer `CRON_SECRET`).
- **Bảo mật**: phiên HMAC cookie có `jti` (logout thu hồi phía server), mật khẩu scrypt, rate limit đăng nhập lưu DB, không trả `password_hash`, không có service key ở client.
- Tài liệu vận hành: `docs/ENV.md`, quyết định: `docs/DECISIONS.md`, mẫu Excel: `docs/EXCEL_TEMPLATE.md`.

## 4. Quyết định đã khoá (tóm tắt — chi tiết `docs/DECISIONS.md`)
1. Role admin / manager / viewer(EPC). 2. Template Excel theo DECISIONS #2. 3. Import từng dòng + dry-run; sai cấu trúc ⇒ từ chối file.
4. UPSERT theo khoá (borehole, session, soil, spt, rig). 5. SPT N 0–100, R/"50/15cm" ⇒ 50 + refusal. 6. Chậm tiến độ theo hố + cộng dồn, planned ≥ 5 m, > 20 %.
7. Đánh giá cảnh báo sau import/ingest + cron + lazy. 8. IoT contract, 6 trạng thái, down/offline = dừng máy. 9. Email dry-run, gửi thật cần Hoàng duyệt.
Ngưỡng 11:55 (strict): dừng > 2 h; core < 85 %; RQD < 25 % (info); IoT im lặng > 15 phút khi drilling; vượt sâu > 0,5 m; geofence > 200 m.
8 mặc định 12:07: sheet SoilLayers/SPT tuỳ chọn; trùng khoá trong file ⇒ từ chối; IoT trùng giữ bản đầu; ts ≤ +10 phút, ≥ 2020;
VN2000 lưu raw (tham số Hà Nội KTT 105°00′ múi 3° cấu hình sẵn, tắt); ca 1 06–18 / ca 2 18–06; email gồm open + ack; cần domain verify.

## 5. Rủi ro
| Rủi ro | Mức | Cách giảm |
|---|---|---|
| Không được truy cập DB IoT của đơn vị cấp máy / chỉ được đọc DB production | Cao | Xin read-replica, view riêng hoặc API/export định kỳ; thoả thuận 3 bên; Phase 0 không phụ thuộc IoT |
| Quyền sở hữu dữ liệu (nhà thầu, EPC, đơn vị cấp máy, CĐT) | Cao | Khách sở hữu dữ liệu; cho xuất toàn bộ bất cứ lúc nào |
| Lưu trữ dữ liệu tại VN (Luật BVDLCN 91/2025/QH15) | TB | Luật sư xác nhận; phương án host tại VN |
| Mẫu Excel thật khác mẫu giả lập | TB | Map cột linh hoạt (alias, không phân biệt hoa/thường), báo lỗi rõ dòng; xin file thật sớm |
| Toạ độ VN-2000 chưa chuyển đổi; GPS máy sai vài mét | TB | Lưu raw + cảnh báo; Phase 2 dùng PROJ + điểm khống chế; GPS chỉ để giám sát |
| License ảnh vệ tinh / open-source khi bán SaaS | TB | Esri cần tài khoản ArcGIS + "Powered by Esri", không tự host tile; tránh EOX cloudless, ThingsBoard mới, n8n, Airbyte, EMQX |
| Serverless: trạng thái trong bộ nhớ không chia sẻ giữa instance | TB | Mọi trạng thái (import, cảnh báo, IoT, limiter, phiên thu hồi) lưu Postgres khi `DATA_SOURCE=postgres` |
| Vercel Hobby cron 1 lần/ngày | Thấp | Đánh giá lazy khi mở trang + sau ingest; cron ngoài (GitHub Actions / pg_cron) sau MVP |
| Resend `onboarding@resend.dev` chỉ gửi cho chủ tài khoản | Thấp | Sa verify domain trước khi gửi EPC |
