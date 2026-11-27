# DrillHub Quan trắc

Phần mềm báo cáo và giám sát **quan trắc địa kỹ thuật** (pilot: CP Thế Giới Kỹ Thuật Miền Bắc). Kế hoạch: `plan.md`.
Next.js 16 (App Router) + TypeScript + Tailwind 4, exceljs; Supabase Postgres (bảng đăng nhập ở schema `drill`), Vercel, Resend.

> **M0 (đang làm):** đã gỡ toàn bộ module khoan (máy khoan, hố khoan, IoT, bản đồ/geofence, báo cáo ngày khoan, dữ liệu demo Metro L5).
> Code cũ còn trong lịch sử Git (tag `phase-0` … `phase-1.1`). Trang chủ sau đăng nhập: "DrillHub Quan trắc — đang xây dựng".
> M1: nhập workbook 12 sheet → Δ → ngưỡng 3 cấp → dashboard → báo cáo chu kỳ / tháng.

## Chạy local
```bash
npm install
npm run dev            # DATA_SOURCE=memory, không cần DB
```
Tài khoản demo: admin / manager / viewer `@demo`. Mật khẩu **không có trong repo** (`/workspace/secrets/drillhub-demo-accounts`).

| Lệnh | Việc |
|---|---|
| `bash scripts/gate.sh` | tsc + lint + vitest (+ test tích hợp PG nếu có PG cục bộ) + build — chạy trước mỗi push |
| `bash scripts/test-migrations.sh` | kiểm tra migration 0001–0004 trên PG17 cục bộ (áp dụng 2 lần, trạng thái prod hiện tại, RLS/grant) |

## Còn giữ sau M0
- Đăng nhập, phân quyền admin / manager / viewer, giới hạn đăng nhập (10 lần sai / 15 phút), đăng xuất thu hồi phiên.
- `/api/health` (public), `/api/health/db` (public chỉ `{ok}`; chi tiết cần Bearer CRON_SECRET hoặc admin).
- Khung email Resend (mặc định dry-run), khung cron (`/api/cron/ping`, Bearer CRON_SECRET, không lên lịch).
- Khung nhập Excel: `POST /api/import/inspect` (≤ 4 MB, chỉ .xlsx, chống zip bomb, exceljs) trả danh sách sheet, chưa lưu.
- Bản nháp schema quan trắc (`monitor`, migration 0006) nằm ở nhánh `feat/monitor-schema-draft`, **chưa** thuộc PR #5 và **không** áp dụng lên DB.

## Bảo mật
Không commit secret (`.env.example` chỉ có tên biến), không commit file Excel/PDF của khách, không service key ở client
(chỉ `drill_app` phía server), không trả `password_hash`, mọi bảng RLS FORCE + policy `drill_app_all`, không đụng `amc_*`.
