# RESULTS M3 — Lọc điểm trống + Dashboard Inclinometer

> 28/11/2026 · Nhánh `feat/m3-bugfix` (tiếp nối) · **Không deploy Vercel**.

## Gate

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | PASS |
| `next build` | PASS |
| Golden M1 | 31/31 PASS |
| E2E local | **49/49** PASS |

## Fix 1 — Điểm quan trắc không có số liệu

- Dashboard mặc định **"Chỉ điểm có số liệu"** (bỏ tick để hiện tất cả).
- Thêm filter **Loại đo**; map + danh sách + biểu đồ cùng dùng danh sách đã lọc.
- Với project E2E: 167 điểm `kingpost_tilt` và 8 điểm `slab_crack` không có `derived` giờ bị ẩn mặc định (301 tổng → chỉ hiện điểm có số).
- Giá trị **0 hợp lệ** vẫn được giữ lại (không ẩn số đo bằng 0).

## Fix 2 — Dashboard Inclinometer

| Việc | Chi tiết |
|---|---|
| Trang `/inclinometer` | Chọn điểm INC, chu kỳ, so sánh kỳ trước; link trên thanh điều hướng |
| API `GET /api/monitor/incl-profiles` | Trả instruments/cycles/readings/derived; kiểm tra `requireProjectAccess` |
| Biểu đồ profile | ECharts: ΔA = A+−A−, ΔB = B+−B− theo độ sâu; overlay dashed cho kỳ so sánh |
| Bảng số + cực trị | Hiện `derived` (mm) khi có `scalePerUnit`; nếu không có thì thông báo rõ ràng "chưa tính cực trị, không tự bịa hệ số" |

## E2E mới

| ID | Ca | Kết quả |
|---|---|---|
| M3-34 | `/inclinometer` render | PASS |
| M3-35 | API profile INC (9 instruments, 2 readings, 2 cycles) | PASS |
| M3-36 | `/inclinometer` không truyền `projectId` vẫn tự chọn project có INC | PASS |

## Fix sau QA
Khi vào `/inclinometer` không kèm `?projectId=...`, API trả **400 "Thiếu projectId"** nên trang trống. Đã sửa: server component tự chọn project có nhiều instrument inclinometer nhất; client thêm dropdown **Dự án** để đổi project.

## Verdict

**PASS.** Merge tiếp vào `feat/m3-bugfix` / `main`. Không deploy; email thật vẫn tắt.
