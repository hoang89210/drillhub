# Template Excel nhập dữ liệu (DECISIONS.md #2–#5, khoá ngày 27/11/2026)

Một file `.xlsx` (≤ **4 MB**), gồm 5 sheet đặt tên đúng: **`Rigs`, `Boreholes`, `DrillSessions`, `SoilLayers`, `SPT`**.
Cả 5 sheet phải có mặt (một sheet có thể chỉ có dòng tiêu đề). Sheet khác hoặc sheet ẩn bị bỏ qua.
File mẫu: [`samples/drillhub_mau_gia_lap.xlsx`](../samples/drillhub_mau_gia_lap.xlsx) (DỮ LIỆU GIẢ LẬP), hoặc nút **Tải file mẫu** trong app.

## Quy tắc chung

- **Tiêu đề cột**: so khớp theo tên (không theo vị trí), bỏ khoảng trắng đầu/cuối, không phân biệt hoa/thường
  (`  MA_HO ` = `ma_ho`). **Dấu tiếng Việt có ý nghĩa**: `ma_hố` ≠ `ma_ho` ⇒ coi như thiếu cột ⇒ từ chối cả file.
  Dòng tiêu đề được tìm trong 10 dòng đầu. Cột thừa bị bỏ qua. Cột trùng tên ⇒ từ chối cả file.
  (Tuỳ chọn `IMPORT_ACCEPT_ALIASES=1` để chấp nhận thêm tên tiếng Việt/tiếng Anh — mặc định tắt.)
- **Lỗi cấu trúc** (thiếu sheet / thiếu cột bắt buộc / cột trùng / file không phải xlsx) ⇒ **từ chối cả file**, không ghi gì.
- **Lỗi dòng** ⇒ dòng đó bị bỏ qua, các dòng đúng vẫn nhập; báo cáo lỗi theo **sheet + số dòng Excel + cột + lý do**.
  Dòng thuộc hố khoan bị lỗi ở sheet `Boreholes` được gộp thành 1 cảnh báo (không lặp lỗi).
- **Kiểm tra trước (dry-run)**: `POST /api/import` với `dryRun=1` (nút "Kiểm tra trước") — không ghi dữ liệu.
- **Nhập lại = UPSERT** theo khoá (không tạo trùng); mỗi lần nhập ghi một `import_batch`:

  | Thực thể | Khoá |
  |---|---|
  | Máy (`Rigs`) | `ma_may` |
  | Hố khoan (`Boreholes`) | (project, `ma_ho`) |
  | Ca khoan (`DrillSessions`) | (project, `ngay`, `ca`, `ma_may`, `ma_ho`) |
  | Địa tầng (`SoilLayers`) | (`ma_ho`, `tu_do_sau`) |
  | SPT (`SPT`) | (`ma_ho`, `do_sau`) |
  | Core/RQD (từ `DrillSessions`) | (`ma_ho`, `tu_do_sau`) → bảng `drill.core_recovery` |

  Trùng khoá trong cùng một file: giống hệt ⇒ cảnh báo, bỏ dòng sau; khác nhau ⇒ lỗi ở dòng sau.
- **Ngày**: ô Date của Excel, số serial Excel, `yyyy-mm-dd` hoặc `dd/mm/yyyy` (không bao giờ đảo ngày/tháng).
- **Số**: chấp nhận dấu phẩy thập phân (`12,5`). Ô công thức chưa có giá trị tính sẵn ⇒ lỗi dòng (không tự coi là 0).
- **Text**: chuẩn hoá NFC, bỏ ký tự điều khiển; lưu dạng text thuần (không chạy công thức); tối đa 1000 ký tự.
- **Mã máy / mã hố** ở `DrillSessions`, `SoilLayers`, `SPT` phải có trong file (sheet `Rigs`/`Boreholes`) hoặc đã có trong hệ thống.
- **Toạ độ**: `WGS84` ⇒ `x` = kinh độ, `y` = vĩ độ (kiểm tra phạm vi, gợi ý khi đảo x/y).
  `VN2000` ⇒ lưu **nguyên giá trị** (`raw_x`, `raw_y`, `crs`) + cảnh báo **"chưa chuyển đổi"**; không tạo điểm WGS84 giả,
  hố không hiện trên bản đồ / geofence cho tới khi có chuyển đổi.
- **SPT N**: số nguyên 0–100. `R`, `refusal`, `chối`, `>50`, `50/15cm` (dạng `a/b cm`) ⇒ N = 50, `refusal = true`,
  giữ nguyên text gốc. Thiếu `N` nhưng có `n2`, `n3` ⇒ N = n2 + n3.
- **Core recovery / RQD** nằm trên sheet `DrillSessions` (`core_recovery_pct`, `rqd_pct`, 0–100); importer ghi thành
  hiệp lấy mẫu (`drill.core_recovery`) với khoảng độ sâu = `tu_do_sau`–`den_do_sau` của ca, và cả trên `drill_session`.
- **Cảnh báo (không chặn)**: ca khoan 0 m, ngày ở tương lai, có giờ dừng nhưng thiếu lý do, khoan vượt độ sâu thiết kế.
- **Lỗi dòng** điển hình: `den_do_sau` < `tu_do_sau`, `gio_chay`/`gio_dung` ngoài 0–24 hoặc tổng > 24, `ca` khác 1/2,
  mã máy/hố không tồn tại, số không hợp lệ, độ sâu thiết kế ≤ 0.

## Cột theo sheet

Các cột không có trong DECISIONS #2 (`trang_thai`, `muc_nuoc_ngam`, `ly_trinh`, `khu_vuc`) là **tuỳ chọn mở rộng**,
có thể bỏ trống hoặc không có.

### `Rigs` (bắt buộc có sheet)

| Cột | Bắt buộc | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|---|
| `ma_may` | ✔ | chữ | ≤ 50 ký tự | Mã máy |
| `loai_may` |  | chữ | ≤ 100 ký tự | Loại máy |
| `nha_cung_cap` |  | chữ | ≤ 200 ký tự | Nhà cung cấp |
| `iot_device_id` |  | chữ | ≤ 100 ký tự | Mã thiết bị IoT |
| `trang_thai` |  | trạng thái |  | Trạng thái |

### `Boreholes` (bắt buộc có sheet)

| Cột | Bắt buộc | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|---|
| `ma_ho` | ✔ | chữ | ≤ 50 ký tự | Mã hố |
| `x` | ✔ | số |  | X (kinh độ nếu WGS84) |
| `y` | ✔ | số |  | Y (vĩ độ nếu WGS84) |
| `he_toa_do` |  | WGS84 \| VN2000 |  | Hệ toạ độ (WGS84\|VN2000) |
| `cao_do` |  | số | ≥ -500, ≤ 9000 | Cao độ (m) |
| `do_sau_thiet_ke` | ✔ | số | > 0, ≤ 3000 | Độ sâu thiết kế (m) |
| `ngay_bat_dau_ke_hoach` |  | ngày |  | Ngày bắt đầu KH |
| `ngay_ket_thuc_ke_hoach` |  | ngày |  | Ngày kết thúc KH |
| `muc_nuoc_ngam` |  | số | ≥ 0, ≤ 500 | Mực nước ngầm (m) |
| `ly_trinh` |  | chữ | ≤ 50 ký tự | Lý trình |
| `khu_vuc` |  | chữ | ≤ 50 ký tự | Khu vực |

### `DrillSessions` (bắt buộc có sheet)

| Cột | Bắt buộc | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|---|
| `ngay` | ✔ | ngày |  | Ngày |
| `ca` |  | 1 hoặc 2 |  | Ca (1|2) |
| `ma_may` | ✔ | chữ | ≤ 50 ký tự | Mã máy |
| `ma_ho` | ✔ | chữ | ≤ 50 ký tự | Mã hố |
| `tu_do_sau` | ✔ | số | ≥ 0, ≤ 3000 | Từ độ sâu (m) |
| `den_do_sau` | ✔ | số | ≥ 0, ≤ 3000 | Đến độ sâu (m) |
| `gio_chay` | ✔ | số | ≥ 0, ≤ 24 | Giờ chạy |
| `gio_dung` |  | số | ≥ 0, ≤ 24 | Giờ dừng |
| `ly_do_dung` |  | chữ | ≤ 300 ký tự | Lý do dừng |
| `core_recovery_pct` |  | số | ≥ 0, ≤ 100 | Core recovery (%) |
| `rqd_pct` |  | số | ≥ 0, ≤ 100 | RQD (%) |
| `ghi_chu` |  | chữ | ≤ 1000 ký tự | Ghi chú |

### `SoilLayers` (bắt buộc có sheet)

| Cột | Bắt buộc | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|---|
| `ma_ho` | ✔ | chữ | ≤ 50 ký tự | Mã hố |
| `tu_do_sau` | ✔ | số | ≥ 0, ≤ 3000 | Từ độ sâu (m) |
| `den_do_sau` | ✔ | số | ≥ 0, ≤ 3000 | Đến độ sâu (m) |
| `mo_ta_dat` | ✔ | chữ | ≤ 1000 ký tự | Mô tả đất |
| `ky_hieu_lop` |  | chữ | ≤ 30 ký tự | Ký hiệu lớp |

### `SPT` (bắt buộc có sheet)

| Cột | Bắt buộc | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|---|
| `ma_ho` | ✔ | chữ | ≤ 50 ký tự | Mã hố |
| `do_sau` | ✔ | số | ≥ 0, ≤ 3000 | Độ sâu (m) |
| `n1` |  | số nguyên | ≥ 0, ≤ 100 |  |
| `n2` |  | số nguyên | ≥ 0, ≤ 100 |  |
| `n3` |  | số nguyên | ≥ 0, ≤ 100 |  |
| `N` |  | số nguyên 0–100, `R`, `50/15cm` |  |  |
| `ghi_chu` |  | chữ | ≤ 1000 ký tự | Ghi chú |
