# samples/ — DỮ LIỆU GIẢ LẬP (SIMULATED DATA)

> **Toàn bộ dữ liệu trong thư mục này là GIẢ LẬP**, không phải số liệu khảo sát thực tế.
> Dự án giả lập: *Khảo sát địa chất tuyến Metro số 5 Văn Cao – Hòa Lạc, Hà Nội* (project `is_demo=true`).

| File | Nội dung |
|---|---|
| `drillhub_mau_gia_lap.xlsx` | File mẫu đúng template (DECISIONS #2): sheet `Rigs`, `Boreholes`, `DrillSessions`, `SoilLayers`, `SPT` (+ sheet `README` bị bỏ qua khi nhập). 4 hố mới L5-BH31..34 trên nhánh depot, máy mới KD-06, 7 ca khoan, địa tầng đồng bằng sông Hồng (Đ1–Đ7), SPT mỗi 2 m (có "50/12cm" = chối), mực nước ngầm 2–5 m. Nhập vào bản demo → toàn bộ dòng hợp lệ. |
| `drillhub_mau_co_loi_gia_lap.xlsx` | Giống trên + 5 dòng lỗi cố ý để xem báo cáo lỗi theo dòng Excel: Boreholes!6 (toạ độ ngoài phạm vi), DrillSessions!9 (mã máy KD-99 không tồn tại), !10 (đến < từ), !11 (giờ chạy 30 > 24), SPT!24 (N = "nhiều"). Các dòng còn lại vẫn được nhập (import từng dòng). |

Tạo lại (ngày tham chiếu mặc định 2026-11-27):

```bash
npm run samples            # hoặc: npm run samples -- 2026-12-01
```

Trong app: trang **Nhập dữ liệu → Tải file mẫu** tạo cùng file với ngày tương đối theo hôm nay
(`/api/samples/template`, `?errors=1` cho bản có lỗi). Cấu trúc cột: [`docs/EXCEL_TEMPLATE.md`](../docs/EXCEL_TEMPLATE.md).

Dữ liệu demo trong app (30 hố L5-BH01..30, 5 máy KD-01..05, IoT giả lập) được sinh bằng code
(`src/lib/sim/seed.ts`, `src/lib/sim/iot.ts`), không đọc từ thư mục này.
