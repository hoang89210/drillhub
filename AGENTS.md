<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:drillhub-project-rules -->

## DrillHub Quan trắc: đọc trước khi code

Hướng sản phẩm từ 27/11/2026: **phần mềm báo cáo quan trắc địa kỹ thuật** cho nhà thầu quan trắc (khách pilot: TGKT Miền Bắc). **Module khoan đã bỏ hẳn**; đừng thêm lại máy khoan, hố khoan, IoT rig, geofence.

- Kế hoạch tổng thể: `docs/PLAN_TONG_THE.md` (mục 6 là hướng dẫn cho agent code). Dữ liệu và data model: `docs/PHAN_TICH_DU_LIEU.md`. `plan.md` chỉ là con trỏ.
- Dữ liệu quan trắc ở schema Postgres `monitor`; schema `drill` chỉ còn bảng xác thực (`app_user`, `revoked_session`, `login_attempt`). **Không đụng bảng `amc_*`.**
- 12 sheet Excel của khách là **bảng báo cáo**, không phải dữ liệu thô: không map 1 sheet = 1 bảng; chỉ nhập số đo gốc và tham số, cột công thức tính lại bằng code.
- **Không đưa file khách (Excel/PDF/số thật) vào Git.** Số dùng trong test phải là số mô phỏng gắn nhãn synthetic. Không bịa công thức hoặc ngưỡng.
- Mở PR, không push vào `main`; merge cần anh Hoàng duyệt. Không áp migration lên production, không bật email thật (`EMAIL_DRY_RUN=true`).
- Trước mỗi push: `bash scripts/gate.sh` (tsc, lint, vitest, build).

<!-- END:drillhub-project-rules -->
