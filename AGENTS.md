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
- Mở PR, không push vào `main`; merge vào `main` cần anh Hoàng duyệt. Không áp migration lên production, không bật email thật (`EMAIL_DRY_RUN=true`).
- Trước mỗi push: `bash scripts/gate.sh` (tsc, lint, vitest, build).
- Quy trình làm việc theo **đợt** (chi tiết `docs/PLAN_TONG_THE.md` mục 5), áp dụng từ 29/11/2026 để tiết kiệm token:
  1. Gộp 2–3 phase thành một đợt. Thọ code từng phase trên nhánh `feat/…` hoặc `fix/…`, mở PR vào nhánh tích hợp `release/<milestone>` (ví dụ `release/m1`), **không** vào `main`.
  2. Nga test local (unit, typecheck, app với DB test) ngay khi PR vào release; bug trả thẳng về Thọ, không qua Sa.
  3. Hết đợt: Nga chạy một vòng regression đầy đủ trên Vercel preview của nhánh release (tự build khi push, không cần Sa).
  4. Tất cả xanh: lead trình anh Hoàng duyệt **một lần** merge vào `main`; sau đó Sa mới deploy production, chạy migration (sau backup) và smoke test.
- Sa chỉ tham gia khi đụng env, migration hoặc lúc release. Báo cáo của bot ngắn (kết quả + lỗi). Báo cáo cho anh Hoàng khi xong đợt hoặc khi bị chặn, không báo mỗi giờ.

<!-- END:drillhub-project-rules -->
