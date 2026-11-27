# DrillHub

Hệ thống báo cáo cho đội khoan thăm dò (MVP). Next.js 16 (App Router) + TypeScript + Tailwind 4,
ECharts, exceljs; Supabase Postgres + PostGIS (schema `drill`), Vercel, Resend.

> **Bản hiện tại chạy bằng DỮ LIỆU GIẢ LẬP** (SIMULATED): khảo sát địa chất tuyến Metro số 5
> Văn Cao – Hòa Lạc, Hà Nội — 30 hố khoan, 5 máy, địa tầng đồng bằng sông Hồng, IoT giả lập.
> Không cần database. Banner "DỮ LIỆU GIẢ LẬP" hiển thị trên mọi trang (`project.is_demo = true`).

## Chạy local

```bash
npm ci
npm run dev                 # http://localhost:3000  → /login
```

Tài khoản demo: `admin@demo`, `manager@demo`, `viewer@demo` (role theo DECISIONS #1).
Mật khẩu **không có trong repo**: xem `/workspace/secrets/drillhub-demo-accounts` (chmod 600) hoặc
đặt `DEMO_USERS_JSON` với hash của bạn.

Không cần `.env` khi chạy local (secret dev tự dùng giá trị chỉ-dành-cho-dev). Xem `.env.example` để biết tên biến.

| Lệnh | |
|---|---|
| `npm run lint` / `npm run typecheck` / `npm test` / `npm run build` | kiểm tra (đều phải pass) |
| `npm run samples` | tạo lại `samples/*.xlsx` (giả lập) |
| `npm run simulate -- --url <base>/api/iot/ingest` | gửi IoT giả lập vào ingest (cần `INGEST_API_KEY` trong env) |
| `npm run check:fixtures` | chạy bộ Excel fixtures của QA qua guard + parser (in kết quả) |

Biến môi trường: [`docs/ENV.md`](docs/ENV.md). Template Excel: [`docs/EXCEL_TEMPLATE.md`](docs/EXCEL_TEMPLATE.md).

## Tính năng (Phase 0)

- **Đăng nhập** (cookie HMAC `dh_session`, 12 h), phân quyền admin / manager / viewer. Ẩn danh không đọc được trang/API nào.
- **Dashboard**: KPI (mét khoan, % chậm tiến độ, hố xong/đang khoan/chưa khoan, giờ dừng), biểu đồ tiến độ thực tế vs kế hoạch,
  năng suất máy, lý do dừng, chất lượng mẫu (core recovery/RQD), danh sách hố, địa tầng + SPT theo hố.
- **Hố khoan**: danh sách + chi tiết hố (ca khoan, địa tầng, SPT, core).
- **Nhập Excel** (`/import`, `POST /api/import`): kiểm tra trước (dry-run), import từng dòng, báo lỗi theo dòng Excel, UPSERT, lịch sử.
- **Cảnh báo** (`/alerts`): 8 luật cấu hình được (admin), đánh giá sau import / sau IoT ingest / `/api/cron/evaluate` / khi mở dashboard
  (IoT silence lazy), dedupe theo `dedupe_key` (1 cảnh báo chưa xử lý mỗi khoá), resolve rồi tái phát được.
- **Báo cáo ngày** (`/reports`): xem trước HTML email, CSV, "Gửi thử", cron 18:00 ICT; mặc định **dry-run**.
- **IoT ingest** `POST /api/iot/ingest` (alias `/api/ingest/iot`) theo DECISIONS #8 + IoT giả lập "lazy tick".

### Ngưỡng cảnh báo mặc định (DECISIONS "Bổ sung 11:55", so sánh chặt)

| Luật | Mặc định |
|---|---|
| Chậm tiến độ (theo hố + cộng dồn dự án) | (planned − actual)/planned **> 20%**, chỉ khi planned ≥ 5 m; planned = thiết kế × (as_of − start)/(end − start) |
| Máy dừng | **> 2 giờ** liên tục trong ca (đúng 120 phút = không cảnh báo) |
| Core recovery | **< 85%** |
| RQD | **< 25%** (mức info) |
| SPT bất thường | chối ở độ sâu < 5 m, HOẶC N giảm > 50% so với SPT gần nhất phía trên cùng loại đất, HOẶC N > 50 |
| Vượt độ sâu thiết kế | **> thiết kế + 0.5 m** |
| Mất IoT | **> 15 phút**, chỉ khi máy đang `drilling` |
| Geofence | ra ngoài ranh dự án **> 200 m** (trên ranh = bên trong) |

## Kiến trúc dữ liệu — thay dữ liệu giả lập bằng dữ liệu thật

Mọi trang, luật cảnh báo và báo cáo chỉ gọi interface **`DrillRepository`** (`src/lib/data/repository.ts`).
Nguồn dữ liệu chọn ở một chỗ: `src/lib/data/index.ts` theo `DATA_SOURCE`.

| `DATA_SOURCE` | Nguồn |
|---|---|
| `memory` (mặc định) | `MemoryRepository` + `src/lib/sim/seed.ts` (giả lập, trong RAM; mất khi server khởi động lại) |
| `postgres` | Schema `drill` (Supabase) qua `DATABASE_URL` — adapter làm ở Phase 1 |

Để dùng dữ liệu thật:
1. Sa áp migration `supabase/migrations/0001` → `0002` → **`0003_align_decisions.sql`** lên Supabase.
2. Viết `PostgresRepository implements DrillRepository` (Phase 1) và đặt `DATA_SOURCE=postgres`, `DATABASE_URL`, `DB_SCHEMA=drill`.
3. Nhập dữ liệu thật bằng file Excel theo template, và/hoặc cho thiết bị IoT POST vào `/api/iot/ingest`
   (gán `iot_device_id` cho từng máy trong sheet `Rigs`).
4. Project thật có `is_demo = false` ⇒ không còn banner giả lập và không chạy IoT giả lập.

## Bảo mật

- Không commit secret; `.env.example` chỉ có tên biến. Không có service key trong bundle client (chỉ dùng `drill_app` phía server).
- Cron route bắt buộc `Authorization: Bearer $CRON_SECRET`; ingest bắt buộc `x-api-key`.
- Không bao giờ trả `password_hash`; mật khẩu băm scrypt; login giới hạn 10 lần / 15 phút / IP.
- Upload ≤ 4 MB, kiểm tra zip (chống zip bomb, .xls, CSV/HTML đổi đuôi) trước khi parse; dùng **exceljs** (không dùng package npm `xlsx`).
- CSV chống formula injection; HTML email escape toàn bộ dữ liệu.
