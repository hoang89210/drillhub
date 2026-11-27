# test-data — dữ liệu thô của bộ demo Hanoi Metro tuyến 5 (GIẢ LẬP)

Toàn bộ file trong thư mục này là **dữ liệu tổng hợp (giả lập)**, sinh từ seed `src/lib/sim/seed.ts`
(dự án "Khảo sát địa chất tuyến Metro số 5 Văn Cao – Hòa Lạc", `is_demo = true`).
Không có bí mật, mật khẩu, khoá API hay mã băm. Toạ độ WGS84; tên công ty có hậu tố "(giả lập)".

Sinh lại (cố định ngày để file ổn định):

```bash
npx tsx --tsconfig tsconfig.json scripts/gen-test-data.ts 2026-11-27
```

## Danh sách file

| File | Nội dung | Dùng cho màn hình / báo cáo |
|---|---|---|
| `excel/hanoi-metro-l5_ho-khoan-core-log_day-du.xlsx` | Đủ 6 sheet theo mẫu khoá: **Rigs** (5 máy KD-01…05, `iot_device_id` DEV-KD0x), **Boreholes** (30 hố L5-BH01…30, lý trình, độ sâu thiết kế, kế hoạch, mực nước ngầm), **DrillSessions** (116 ca khoan: ngày, ca 1/2, máy, hố, từ–đến, giờ chạy/dừng, lý do dừng), **SoilLayers** (104 lớp đất đồng bằng sông Hồng), **SPT** (291 thí nghiệm, có "R" / "50/15cm"), **CoreRQD** (28 đoạn core recovery / RQD) | Tổng quan (KPI mét khoan, tiến độ, năng suất máy, downtime, core/RQD), Hố khoan (địa tầng + SPT), Máy khoan (mét/ngày, giờ chạy/dừng), Cảnh báo (chậm tiến độ, máy dừng, core thấp, SPT bất thường, vượt độ sâu), Báo cáo ngày |
| `excel/hanoi-metro-l5_ca-khoan-hang-ngay.xlsx` | Chỉ 3 sheet bắt buộc (Rigs, Boreholes, DrillSessions) — kiểu file nhà thầu gửi hằng ngày, không có địa tầng | Như trên trừ địa tầng/SPT; dùng để thử nhập lại (UPSERT, không tạo trùng) |
| `iot/readings_48h.csv` | 1.117 bản ghi IoT mỗi 10 phút trong ~47 giờ của 4 máy có IoT (KD-05 bảo dưỡng không gửi): `device_id, rig_code, ts, lat, lon, depth_m, rop_m_h, torque_knm, pressure_bar, rpm, status` | Bản đồ (vị trí, vệt di chuyển), Máy khoan (timeline trạng thái, biểu đồ độ sâu/ROP/mô-men/áp lực/vòng quay), cảnh báo mất IoT / ra ngoài geofence |
| `iot/payload_DEV-KD0x.json` | 1 payload/thiết bị, đúng hợp đồng ingest (`{device_id, readings[≤500]}`), 12 bản ghi cuối (2 giờ) | Gửi thẳng vào `POST /api/iot/ingest`; Nguồn dữ liệu › IoT (tín hiệu cuối) |
| `iot/payload_vendor-format_DEV-KD01.json` | 3 bản ghi theo **định dạng riêng của nhà cung cấp** (`time, latitude, longitude, bit_depth_ft, rop_ft_h, torque_nm, pump_psi, rpm, state`) | Thử **ánh xạ trường** theo thiết bị (ft → m, ft/h → m/h, N·m → kN·m, psi → bar) ở Nguồn dữ liệu › IoT |
| `geofence/hanoi-metro-l5_geofence.geojson` | FeatureCollection: ranh giới dự án (hành lang 800 m dọc tuyến, `buffer_m` 200 của luật geofence), tuyến Metro 5 (LineString), 30 hố khoan (Point) | Bản đồ (ranh giới, tuyến, hố), luật "Ra ngoài geofence > 200 m" (KD-02 ở ngoài ~1 km trong demo) |

## Nhập lại

**Excel** (quyền admin/manager):
- Trang **Nhập Excel** (`/import`): chọn file → *Kiểm tra* (không ghi) → *Nhập*.
- Hoặc **Nguồn dữ liệu › Excel** (`/admin/data-sources?tab=excel`, chỉ admin): chọn file → ánh xạ sheet/cột (file này dùng đúng tên chuẩn nên tự khớp) → *Kiểm tra dữ liệu* (lỗi từng dòng, trùng khoá) → *Xác nhận nhập*. File gốc được lưu và tải lại được ở *Lịch sử nhập* (cần migration 0005).
- API: `curl -b cookie.txt -F file=@test-data/excel/hanoi-metro-l5_ca-khoan-hang-ngay.xlsx -F dryRun=1 https://<host>/api/import`
- Nhập lại cùng file = cập nhật theo khoá (máy `ma_may`; hố `ma_ho`; ca `ngay+ca+ma_may+ma_ho`; lớp đất/SPT/core theo hố + độ sâu) — không tạo bản ghi trùng.

**IoT** (thiết bị phải đã gán cho máy qua `Rigs.iot_device_id`, ví dụ nhập file Excel ở trên trước):

```bash
curl -X POST https://<host>/api/iot/ingest \
  -H 'content-type: application/json' \
  -H 'x-api-key: <KHOA_THIET_BI_HOAC_KHOA_CHUNG>' \
  --data @test-data/iot/payload_DEV-KD01.json
```

- Khoá theo thiết bị: tạo ở **Nguồn dữ liệu › IoT › Cấu hình › Tạo khoá mới** (chỉ hiện 1 lần). Khoá chỉ dùng được cho đúng `device_id` của nó.
- Định dạng nhà cung cấp: ở **Cấu hình** của DEV-KD01 đặt `depth_m ← bit_depth_ft (ft)`, `rop_m_h ← rop_ft_h (ft/h)`, `torque_knm ← torque_nm (N·m)`, `pressure_bar ← pump_psi (psi)`, `ts ← time`, `lat ← latitude`, `lon ← longitude`, `status ← state`, rồi gửi `payload_vendor-format_DEV-KD01.json`.
- Bản ghi trùng `(device_id, ts)` bị loại (giữ bản đầu tiên); timestamp cũ vẫn nhận nhưng không làm lùi vị trí/trạng thái máy.
- CSV dùng để phân tích/đối chiếu; để gửi CSV vào hệ thống, chuyển thành JSON theo từng `device_id` (tối đa 500 dòng/lần).

**Geofence**: ranh giới của dự án demo được tạo tự động khi seed. Để nạp lại từ file vào DB (Sa, chạy bằng quyền postgres):

```sql
update drill.project set boundary = extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON('<geometry của feature project_boundary>'), 4326)
 where code = '<mã dự án demo>';
```
