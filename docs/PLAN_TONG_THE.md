# DrillHub Quan trắc — Kế hoạch tổng thể

> **Nguồn sự thật duy nhất** của dự án (thay `plan.md`, nay chỉ còn là con trỏ). Phiên bản 27/11/2026, cập nhật lần cuối 29/11/2026 ICT (Asia/Bangkok).
> Viết bằng tiếng Việt để anh Hoàng đọc và tải về; đủ chi tiết để một agent code bên ngoài (Opencode) nhận việc mà **không cần ngữ cảnh chat**.
> Tài liệu liên quan: [`PHAN_TICH_DU_LIEU.md`](PHAN_TICH_DU_LIEU.md) (đọc từng sheet Excel, data model chi tiết, đối chiếu migration 0006), [`NHAT_KY.md`](NHAT_KY.md) (nhật ký đóng băng 27/11 16:57), [`ENV.md`](ENV.md), [`DECISIONS.md`](DECISIONS.md).
> Quy tắc cứng: **merge vào `main` và mọi thay đổi production cần anh Hoàng duyệt**; file khách (Excel/PDF) **không bao giờ vào Git**; không đụng bảng `amc_*`.

## Mục lục
1. Tổng quan sản phẩm
2. Danh sách chức năng theo module
3. Kiến trúc, stack và data model
4. Các phase: M0, M1 (4 tuần), M2, M3, M4
5. Mô hình vận hành của team (quy trình theo đợt; Dev, Test, Ops, Lead)
6. Hướng dẫn cho agent code (Opencode)
7. Rủi ro và câu hỏi mở
8. Hiện trạng và nhật ký thay đổi

---

## 1. Tổng quan sản phẩm

### 1.1 Khách và định vị
**Khách pilot:** Công ty CP Thế Giới Kỹ Thuật Miền Bắc (TGKT Miền Bắc), nhà thầu **quan trắc địa kỹ thuật** (không phải nhà thầu khoan). Quyết định 27/11 17:10 của anh Hoàng: bỏ hẳn module khoan, xây lại hoàn toàn theo tư duy quan trắc.

**Định vị:** phần mềm **báo cáo và giám sát quan trắc địa kỹ thuật** cho nhà thầu quan trắc Việt Nam: nhập số đo theo chu kỳ, tự tính chuyển vị so với gốc và so với kỳ trước, so ngưỡng 3 cấp, cảnh báo trong ngày đo, xuất báo cáo chu kỳ và báo cáo tháng đúng mẫu đang dùng. Tham khảo giao diện MissionOS (Maxwell) nhưng hẹp hơn: làm đúng việc của TGKT Miền Bắc trước, chưa làm 3D/AGS4.

**Việc khách làm hôm nay:** đo theo chu kỳ (thường 3 ngày/lần), tính trên Excel, chép sang báo cáo PDF/Word 70–80 trang gửi tư vấn giám sát, nhà thầu thi công và chủ đầu tư. Báo cáo tháng 7/2026 có dấu hiệu lỗi chép số (ví dụ `05.05`, `01.01`) và bảng Excel có công thức trỏ nhầm dòng (xem `PHAN_TICH_DU_LIEU.md` §2).

### 1.2 Giá trị bán được
- Giảm giờ công làm báo cáo (mục tiêu: từ vài ngày xuống vài giờ).
- Hết lỗi chép số: tính Δ theo mã điểm, một nguồn, xuất báo cáo từ cùng dữ liệu.
- Phát hiện lỗi dữ liệu ngay khi nhập (ô bị Excel đổi thành ngày, số lặp, tọa độ nhảy, công thức Excel khác tính lại).
- Cảnh báo vượt ngưỡng ngay trong ngày đo kèm khuyến nghị (tăng tần suất đo / dừng thi công).
- Một nơi để Coteccons / Core Asia / CĐT xem xu hướng thay vì đọc PDF.

### 1.3 Dự án mẫu (từ bìa báo cáo tháng 7/2026 và file Excel)
| Hạng mục | Nội dung |
|---|---|
| Dự án | Khu chức năng đô thị tại số 233, 233B và 235 đường Nguyễn Trãi, P. Khương Đình, Hà Nội |
| Chủ đầu tư | CP Đầu tư và Phát triển BĐS Minh An |
| TVQLDA và TVGS | Công ty TNHH Quản lý dự án Core Asia |
| Nhà thầu thi công | CP Xây dựng Coteccons |
| Nhà thầu quan trắc | CP Thế Giới Kỹ Thuật Miền Bắc |
| Chuẩn nêu trong báo cáo | TCVN 9360:2024, 9398:2012, 9399:2012, 9364:2024, 10304:2025, 9381:2012; AASHTO T254-80; ASTM D 5092; NĐ 15/2021, 06/2021, 175/2024; Luật Xây dựng 62/2020 |
| Thời gian số liệu | 20/04/2026 → 26/11/2026 |

File Excel và PDF gốc **không commit**; chỉ có mô tả cấu trúc trong repo. Khi phát triển, lấy file từ anh Hoàng (mục 6.3).

### 1.4 Excel của khách: 12 sheet **bảng báo cáo**, không phải dữ liệu thô
Anh Hoàng nhớ 11 sheet; thực tế 12 (sheet 7.1 chỉ là dữ liệu vẽ biểu đồ). Mỗi sheet trộn số đo nhập tay, cột tính bằng công thức, tham số cố định (ngưỡng, mốc khống chế) và ghi chú, nên **không map 1 sheet thành 1 bảng DB**. Chi tiết từng sheet, công thức, phát hiện: [`PHAN_TICH_DU_LIEU.md`](PHAN_TICH_DU_LIEU.md). Tóm tắt:

| # | Sheet | Hạng mục | Điểm đo | Chu kỳ | Ngưỡng trong file | Số đo gốc có trong file? |
|---|---|---|---|---|---|---|
| 1 | `1. CHUYỂN VỊ ĐỈNH TƯỜNG VÂY` | Đỉnh tường vây (toàn đạc) | NT-1…NT-20 và mốc phụ có hậu tố A (28 điểm); 4 mốc khống chế D1, D10, D5, G8 | CK1 20/04 → CK72 06/11/2026 | **40 / 66 / 133,5 mm** | Tọa độ X/Y/Z đã xử lý, không phải góc/cạnh thô |
| 2 | `2. CHUYỂN DỊCH NGANG -INC` | Inclinometer tường vây | INC-01…09 (tấm ống, ví dụ INC-01 = DW4P-4-13) | CK1 22/04 → CK78 26/11/2026 | **70 / 100 / 140 mm** | **Không**: chỉ chuyển vị lớn nhất hướng A/B + độ sâu |
| 3 | `3. CHUYỂN DỊCH MÓNG CẨU THÁP` | Móng cẩu tháp | 4 cẩu × 4 mốc (CT1-1…CT4-4) | CK1 04/05 → CK65 18/11/2026 | cảnh báo **3 cm**, dừng **5 cm** | Tọa độ X/Y/Z |
| 4 | `4. NGHIÊNG THÂN CẨU THÁP` | Nghiêng thân cẩu | 4 cẩu × 2 phương | CK1 10/05 → CK25 18/11/2026 | **1%H** (H<30 m), **1,5%H** (H>30 m) | **Có** (khoảng cách ngang, độ cao 2 điểm) |
| 5 | `5. LÚN NỀN ĐƯỜNG` | Lún nền đường | M1…M18; mốc quốc gia MC1–MC3 | CK1 10/05 → CK28 15/11/2026 | **1 / 1,5 / 2 cm** | Cao độ sau bình sai (không phải số đọc mia) |
| 6 | `6. VẾT NỨT` | Vết nứt đỉnh tường | VN1…VN4 | CK1 09/05 → CK19 20/09/2026 | không có | **Có** (L, A) |
| 7 | `7.MỰC NƯỚC NGẦM` | Nước ngầm | NN1, NN2, NN3 | 25 kỳ, 18/05 → 15/11/2026 | không có | **Có** (mực nước từ đỉnh ống) |
| 7.1 | `7.1 BIỂU ĐỒ MNN` | Dữ liệu vẽ biểu đồ | NN1…3 | — | — | Dán từ sheet 7; **không nhập** |
| 8 | `8.NGHIÊNG KINGPOST` | Nghiêng kingpost | **168** vị trí (K-1…K-184), 2 phương | **4 chu kỳ**: 09/07, 24/08, 06/09, 12/09/2026 | cảnh báo **1/150**, hành động **1/100** | **Có** |
| 9 | `9.VẾT NỨT DẦM SÀN B1` | Vết nứt dầm sàn B1 | B1-VNS1…25 | 5 kỳ, 05/08 → 30/09/2026 | không có | **Có** (dài, rộng, cao độ) |
| 10 | `10.VẾT NỨT DẦM SÀN B2` | Vết nứt dầm sàn B2 | B2-VNS1…8 | CK1 05/08, **chưa có số đo** | không có | Chưa có |
| 11 | `11. Hệ Văng chống` | Hệ văng chống | SR-1…8, SK-1…11 | CK1 10/09 → CK13 30/09/2026 | không có | Tọa độ X/Y/Z (lưới cục bộ, không phải VN-2000) |

Đính chính so với bản `plan.md` cũ: kingpost có 168 vị trí và 4 chu kỳ (không phải 167 vị trí, 1 chu kỳ). Ba hạng mục không có trong mục lục báo cáo tháng 7 (kingpost, dầm sàn B1/B2, văng chống): Excel mới hơn và đầy hơn bản PDF tháng 7.

### 1.5 Kết luận tháng 7/2026 (dùng làm số đối chiếu)
Trang 41 của báo cáo tháng 7:
- INC-01: chuyển vị lớn nhất **−94,29 mm** tại độ sâu −0,5 m, vượt cảnh báo 1 (70 mm); đã tăng tần suất đo. Trong Excel: ô INC-01, đợt đo chung 31/07/2026, hướng A (Excel ghi dương, báo cáo ghi âm).
- NT-5: chuyển vị **82,0 mm**, vượt cảnh báo 1 (70 mm). Excel tính ra lệch khoảng 0,2 mm so với số này ở chu kỳ gần nhất (làm tròn hoặc phiên bản khác).
- Lún nền đường lớn nhất tại mốc ghi là D9: **−8,78 mm** (trong ngưỡng 1 cm). Excel dùng tên M1–M18; phụ lục báo cáo dùng D1–D18 (nhiều khả năng cùng một bộ mốc).
- Báo cáo tháng 7 còn nêu ngưỡng khác Excel: INC **70/100/140 mm**; đỉnh tường **7/10/14 cm**; móng cẩu 3/5 cm; nghiêng cẩu 1%/1,5%; lún nền đường 1/1,5/2 cm; lún công trình chính 5/8/10 cm.

Nhận xét: kết luận "NT-5 vượt cảnh báo 1 (70 mm)" khớp ngưỡng 70/100/140 của báo cáo chứ không khớp 40/66/133,5 của Excel (nếu dùng bộ Excel, 82 mm đã vượt cảnh báo 2). Đây là lý do câu hỏi ngưỡng tường vây phải chốt.

---

## 2. Danh sách chức năng theo module

**M1** = có trong MVP 4 tuần. **Sau** = làm từ M2 trở đi. Mã F-xx để agent code và test tham chiếu.

### 2.1 Dự án, công trường và các bên
| Mã | Chức năng | Phase |
|---|---|---|
| F-01 | Tạo/sửa dự án (tên, địa điểm, hệ tọa độ mặc định, múi giờ, số hợp đồng) | M1 |
| F-02 | Các bên của dự án: chủ đầu tư, TVQLDA/TVGS, nhà thầu thi công, nhà thầu quan trắc, người đại diện ký | M1 |
| F-03 | Danh mục chuẩn áp dụng (mục I.2 báo cáo) | M1 |
| F-04 | Nhiều dự án song song, chuyển dự án nhanh | M2 |

### 2.2 Danh mục thiết bị / hạng mục quan trắc (cho 12 sheet = 11 loại nguồn + 1 sheet biểu đồ)
| Mã | Chức năng | Phase |
|---|---|---|
| F-10 | Danh mục loại: đỉnh tường (prism), inclinometer, móng cẩu, nghiêng cẩu, lún nền đường (settlement), vết nứt (crack_gauge), nước ngầm (piezometer), nghiêng kingpost, văng chống (strut), **vết nứt dầm sàn (slab_crack, thêm mới)** | M1 |
| F-11 | Điểm đo (instrument): mã, nhóm (cẩu CT1, kingpost K-12), vị trí/tấm/lưới trục, tọa độ + hệ tọa độ, ngày lắp, cao độ đỉnh ống, chiều cao, trạng thái (đang đo, vướng, mất, hỏng, ngừng) | M1 |
| F-12 | Sheet 7.1 không phải nguồn: biểu đồ nước sinh từ dữ liệu sheet 7 | M1 |
| F-13 | Máy đo và hiệu chuẩn (toàn đạc, thủy chuẩn, đầu đo INC) | M2 |

### 2.3 Mốc khống chế và hệ tọa độ
| Mã | Chức năng | Phase |
|---|---|---|
| F-20 | Mốc khống chế (D1, D10, D5, G8, MC1–MC3): tọa độ, cao độ quốc gia, trạng thái | M1 |
| F-21 | Hệ tọa độ theo điểm: VN-2000 và lưới cục bộ tầng hầm (văng chống); mọi tọa độ ghi kèm hệ | M1 |
| F-22 | Đổi VN-2000 sang WGS84 để vẽ bản đồ (sinh bằng code, không nhập tay) | M1 |
| F-23 | Kiểm tra ổn định mốc cơ sở theo chu kỳ (tiêu chuẩn Smax ≤ 0,90 mm trong phụ lục báo cáo) | M2 |

### 2.4 Chu kỳ đo và nhập liệu (kể cả import Excel)
| Mã | Chức năng | Phase |
|---|---|---|
| F-30 | Chu kỳ đo (survey_cycle): số CK, ngày, người đo, tần suất bình thường/tăng cường, ghi chú; một chu kỳ có thể trải 2 ngày | M1 |
| F-31 | **Import workbook 12 sheet**: mỗi sheet một hồ sơ (profile) riêng, đọc số đo + tham số, bỏ qua cột tính | M1 |
| F-32 | **Màn hình xem trước và kiểm tra** trước khi ghi: lỗi theo sheet/dòng/ô, chọn nhập hay bỏ, tải báo cáo lỗi | M1 |
| F-33 | **Sửa lỗi ô bị Excel đổi thành ngày** (inclinometer: 114 ô): phát hiện, đánh dấu `invalid`, giữ chuỗi gốc, cho gõ lại; không im lặng chuyển thành timestamp | M1 |
| F-34 | Đối chiếu số tính lại với số cached trong Excel (cảnh báo "Excel khác tính lại": phát hiện công thức Excel trỏ nhầm) | M1 |
| F-35 | Phát hiện số lặp y hệt kỳ trước, tọa độ nhảy bất thường, điểm chưa có trong danh mục | M1 |
| F-36 | Lưu file gốc theo batch (sha256), lịch sử import, hoàn tác batch | M1 |
| F-37 | Form nhập tay trên web cho từng kiểu đo (nghiêng, nước, nứt, tọa độ) | M2 |
| F-38 | Nhập ảnh vết nứt, nhập offline/mất sóng trên điện thoại | M2 |
| F-39 | Nhập từ file máy đo: toàn đạc, thủy chuẩn/HHMAPS, đầu đo inclinometer | M2 (cần file mẫu) |

### 2.5 Giá trị tính
| Mã | Chức năng | Phase |
|---|---|---|
| F-40 | Δ so với **gốc của chính điểm** (lần đo hợp lệ đầu tiên, hoặc gốc đặt lại có lý do) | M1 |
| F-41 | Δ so với kỳ trước **theo mã điểm** (không theo vị trí dòng); bỏ điểm vướng/mất | M1 |
| F-42 | Vector hợp √(Δx²+Δy²) | M1 |
| F-43 | Lún: ΔH mm, dấu "−" lún "+" trồi; trung bình, min, max theo chu kỳ; tốc độ mm/tháng; độ lún lệch (chờ khách giải thích hằng 120000) | M1 |
| F-44 | Nghiêng: f, ε = f/ΔH, Δε, giới hạn %H theo H<30 m / >30 m (cẩu), 1/150 và 1/100 (kingpost) | M1 |
| F-45 | Vết nứt: Δ chiều dài và độ rộng; nước: cao độ mực nước theo cote công trình | M1 |
| F-46 | Inclinometer: nhập bảng tóm tắt cực trị (A/B, độ sâu); tính từ profile theo độ sâu | M1 (tóm tắt) / M2 (profile, cần file đầu đo) |
| F-47 | Tính lại tự động trong cùng transaction khi sửa số thô hoặc đổi gốc; nút "Tính lại toàn dự án" | M1 |

### 2.6 Ngưỡng 3 cấp và cảnh báo
| Mã | Chức năng | Phase |
|---|---|---|
| F-50 | Ngưỡng 3 cấp (cảnh báo 1, cảnh báo 2, hành động/dừng thi công), theo loại hoặc từng điểm, **có hiệu lực theo khoảng thời gian**, ghi nguồn ban hành | M1 |
| F-51 | Ngưỡng có điều kiện (H<30 m và H>30 m), đơn vị riêng (mm, cm, %H, tỷ số 1/150) | M1 |
| F-52 | Hạng mục chưa có ngưỡng thì lưu số và vẽ biểu đồ, **không tự cảnh báo** cho đến khi khách chốt | M1 |
| F-53 | Mở/ack/resolved cảnh báo; luật "tăng tần suất đo" khi vượt cảnh báo 1 | M1 |
| F-54 | Email cảnh báo qua Resend: **dry-run** cho đến khi anh Hoàng duyệt và có domain; ghi `notification_log` | M1 (dry-run) |
| F-55 | Gửi email thật cho CĐT/TVGS/nhà thầu | Sau (cần domain Resend + duyệt) |

### 2.7 Dashboard, bản đồ mặt bằng, biểu đồ

> **Yêu cầu anh Hoàng (27/11):** dashboard **không cần phức tạp**, nhưng bắt buộc có: (1) vị trí từng điểm/thiết bị quan trắc trên map kèm thông số, (2) biểu đồ inclinometer đo độ nghiêng/chuyển vị, (3) bản đồ **ảnh vệ tinh** thể hiện vị trí quan trắc. Bốn mục F-60, F-61, F-64, F-66 dưới đây là phạm vi dashboard M1; các mục khác làm gọn hoặc để sau.

| Mã | Chức năng | Phase |
|---|---|---|
| F-60 | Dashboard 1 trang theo dự án, bố cục đơn giản: thanh tóm tắt (số điểm theo cấp ngưỡng, cảnh báo đang mở, chu kỳ gần nhất) + map + panel biểu đồ | M1 |
| F-61 | **Map vị trí điểm/thiết bị quan trắc** (MapLibre, VN-2000 sang WGS84), marker theo loại thiết bị (INC, mốc tường, mốc lún, giếng nước, nứt, cẩu, kingpost, văng chống), màu theo cấp ngưỡng; điểm vướng/mất hiện rõ. **Bấm vào điểm → popup thông số**: mã điểm, loại, giá trị kỳ mới nhất, Δ so gốc, Δ kỳ trước, tốc độ, ngưỡng 3 cấp, ngày đo, ghi chú; nút mở biểu đồ của điểm | M1 |
| F-66 | **Nền ảnh vệ tinh** cho map (chuyển qua lại vệ tinh / bản đồ đường), zoom tới công trường. Nguồn tile miễn phí có ghi attribution (Esri World Imagery hoặc MapTiler free key, Sa cấp key qua env, không commit); tùy chọn phủ ảnh mặt bằng bố trí mốc của khách (M2) | M1 (ảnh vệ tinh); M2 (phủ mặt bằng khách) |
| F-64 | **Biểu đồ inclinometer**: M1 vẽ chuyển vị/độ nghiêng lớn nhất theo thời gian cho từng ống INC-01..09, kèm 3 đường ngưỡng 70/100/140 mm và độ sâu xảy ra cực trị; chọn nhiều ống để so. M2 thêm profile theo độ sâu (nhiều kỳ chồng) khi có số đọc thô từ đầu đo | M1 (theo thời gian); M2 (profile độ sâu) |
| F-63 | Biểu đồ chuỗi thời gian các hạng mục khác (đỉnh tường, lún, nước ngầm, nghiêng cẩu, vết nứt), mở từ popup điểm | M1 (gọn) |
| F-62 | Bảng theo hạng mục, lọc chu kỳ, xem Δ gốc và Δ kỳ trước | M1 (gọn) |
| F-65 | Vector chuyển vị đỉnh tường trên map | Sau |

### 2.8 Ghi chú hiện trường
| Mã | Chức năng | Phase |
|---|---|---|
| F-70 | Ghi chú theo điểm/chu kỳ: "Vướng đường công vụ" (61 lần trong sheet 1), "không tiếp cận", "mất mốc", "hỏng"; import tự đánh dấu `obstructed` | M1 |
| F-71 | Ảnh đính kèm ghi chú | M2 |

### 2.9 Báo cáo
| Mã | Chức năng | Phase |
|---|---|---|
| F-80 | **Báo cáo chu kỳ**: bảng số, biểu đồ, ngưỡng, ghi chú điểm vướng/mất | M1 |
| F-81 | **Báo cáo tháng đúng mục lục của bản tháng 7**: I. Cơ sở pháp lý và tiêu chuẩn (I.1, I.2, I.3 nguyên nhân biến dạng); II. Kết quả quan trắc (III.1 inclinometer, III.2 đỉnh tường, III.3 móng và thân cẩu, III.4 lún nền đường, III.5 nước ngầm, III.6 vết nứt; mục lục bản gốc đánh số II/III lệch nhau, giữ nguyên hay chuẩn hóa: hỏi khách); IV. Kết luận và kiến nghị; V. Phụ lục (V.1 bình sai, V.2 biểu đồ lún, V.3 hình ảnh, V.4 mặt bằng mốc) | M1 |
| F-82 | **Khối chữ ký 3 bên**: đại diện TVQLDA và TVGS, nhà thầu thi công, nhà thầu quan trắc | M1 |
| F-83 | Xuất PDF; Word nếu khách bắt buộc (câu 5 cũ) | M1 (PDF) / Sau (Word) |
| F-84 | Phụ lục bình sai và ảnh: đính kèm file có sẵn, **chưa OCR/tự sinh** ở M1 | M1 |
| F-85 | Báo cáo nháp sinh lại theo yêu cầu; chỉ bản đã phát hành (`issued`) lưu bất biến | M1 |
| F-86 | Kiểm tra trước khi phát hành: còn điểm chưa có số, còn cảnh báo chưa ack, chu kỳ chưa đủ | M2 |

### 2.10 Người dùng và phân quyền
| Mã | Chức năng | Phase |
|---|---|---|
| F-90 | Đăng nhập, phiên ký HMAC, giới hạn 10 lần sai/15 phút, đăng xuất thu hồi phiên (đã có từ phase cũ, giữ) | M1 (có sẵn) |
| F-91 | Vai trò theo nghiệp vụ: **nhà thầu quan trắc** (nhập liệu, phát hành báo cáo), **TVGS**, **CĐT**, **nhà thầu thi công** (xem, nhận cảnh báo), viewer; ánh xạ lên 3 vai hệ thống hiện tại admin / manager / viewer | M1 (3 vai) |
| F-92 | Tài khoản thật trong `app_user`, phân quyền theo dự án (`project_member`) | M3 |
| F-93 | Cổng riêng cho TVGS/CĐT/nhà thầu thi công: xem mặt bằng, chuỗi thời gian, cảnh báo, tải báo cáo | M3 |

### 2.11 Kiểm toán và lịch sử
| Mã | Chức năng | Phase |
|---|---|---|
| F-95 | Lịch sử import (file, người, ngày, số dòng ok/lỗi) | M1 |
| F-96 | `audit_log`: ai sửa số thô, đổi gốc, đổi ngưỡng, ack cảnh báo, phát hành báo cáo (trước/sau) | M1 |

### 2.12 Thiết bị tự động
| Mã | Chức năng | Phase |
|---|---|---|
| F-99 | Kết nối thiết bị tự ghi (inclinometer/IoT quan trắc) | M4, chỉ khi khách có thiết bị |

---

## 3. Kiến trúc, stack và data model

### 3.1 Stack
| Lớp | Công nghệ | Ghi chú |
|---|---|---|
| Ứng dụng | Next.js 16.4.6 (App Router), TypeScript, React 19, Tailwind 4 | Triển khai trên Vercel, dự án `drillhub` (gói **Hobby**). **Next 16 khác bản bạn biết**: đọc `node_modules/next/dist/docs/` trước khi code (xem `AGENTS.md`) |
| Cron | Vercel Cron | Hobby: **tối đa 1 lần/ngày**, ±59 phút, chỉ production. Việc cần dưới 1 ngày làm kiểu "lazy" khi người dùng mở trang hoặc gọi API với `CRON_SECRET` |
| CSDL | Supabase Postgres, project `jecgkqlincfxsgcqlnzf` | Schema `monitor` (dữ liệu quan trắc). Schema `drill` chỉ còn 3 bảng xác thực. Truy cập runtime qua Supavisor pooler :6543, role `drill_app`, không dùng prepared statement |
| RLS | Mọi bảng `monitor`: ENABLE + FORCE RLS + policy `drill_app_all`; `anon`/`authenticated` không có quyền | Không có service key ở client; chỉ `drill_app` phía server |
| Excel | `exceljs` (không dùng gói `xlsx`) | Đọc cả công thức và giá trị cached (`cell.result`). Giới hạn upload 4 MB, chặn zip-bomb |
| Biểu đồ | ECharts (đã dùng ở phase cũ, M0 gỡ khỏi dependency; M1 thêm lại) | Chuỗi thời gian, profile theo độ sâu |
| Bản đồ | MapLibre GL | Mặt bằng điểm đo |
| PDF/Word | Quyết định ở tuần 3 (đề xuất: PDF dựng từ HTML bằng thư viện chạy được trên Vercel Hobby, không dùng trình duyệt headless; Word bằng `docx`). Ghi vào `DECISIONS.md` |
| Email | Resend, **dry-run** (`EMAIL_DRY_RUN=true`) | Thật cần: `EMAIL_DRY_RUN=false` + `EMAIL_PROVIDER=resend` + `RESEND_API_KEY` + domain xác thực + anh Hoàng duyệt |
| Kiểm thử | Vitest, test tích hợp trên Postgres 17 cục bộ | `bash scripts/gate.sh` |

### 3.2 Hiện trạng cơ sở dữ liệu (27/11/2026)
- Schema `drill` (production): chỉ còn `app_user` (0 dòng), `revoked_session`, `login_attempt`; 14 bảng khoan đã xóa; backup `/workspace/shared/drillhub/backup/drill-20261127-1022.sql` (ngoài Git). Bảng `amc_*` không đổi.
- Schema `monitor`: migration `0006_monitor_schema.sql` (12 bảng) nằm trong **PR #5**, chưa merge. PR #4 (nhánh này) đề xuất sửa 0006 hoặc thêm `0007` theo [`PHAN_TICH_DU_LIEU.md` §7](PHAN_TICH_DU_LIEU.md).
- Migration 0005 (của PR #3 đã đóng) **không bao giờ áp**.

### 3.3 Data model: 4 lớp
Nguyên tắc: **số đo thô** được nhập; **giá trị tính** do code sinh và lưu cache, tính lại khi sửa số thô; **cảnh báo và báo cáo** là đầu ra. Bảng số đo tách **theo kiểu đo**, không dùng một bảng `reading` chung (lý do ở `PHAN_TICH_DU_LIEU.md` §5).

Nguồn nhập: **Form** = nhập tay, **Excel** = import workbook, **Máy** = file máy đo (sau), **HT** = hệ thống sinh.

**Lớp 1, danh mục**
| Bảng | Cột chính | Nguồn |
|---|---|---|
| `project` | id, code (duy nhất), name, client_name, owner_name, location, crs, timezone, is_demo, meta | Form |
| `project_party` (mới) | project_id, role, name, rep_name, rep_title, sign_order, is_signer | Form |
| `standard_ref` (mới) | code, title, applies_to | Form (seed) |
| `instrument_type` | code (PK), name_vi, measure_kind (mới), default_unit, quantities jsonb, has_depth, sort_order | HT (seed) |
| `instrument` | project_id, type_code, code (duy nhất theo dự án), group_code (mới), label, location_desc, x/y/z, crs, lat/lon (sinh bằng code), installed_on, pipe_top_elevation_m, site_datum_offset_m (mới), height_m (mới), depth_m, status, meta | Form, Excel |
| `control_point` | project_id, code, kind, x/y/z, crs, elevation_datum, description, status | Form, Excel |
| `threshold_set` | project_id, type_code hoặc instrument_id, quantity, unit, basis (baseline/previous/absolute/rate), comparison, level1/2/3, valid_from/valid_to, condition jsonb (mới), source, note | Form |
| `instrument_baseline` (mới) | instrument_id, quantity_group, baseline_cycle_id, valid_from, reason | HT, Form |
| `equipment` (mới, M2) | project_id, kind, name, serial, calibrated_until | Form |

**Lớp 2, phiên đo và số đo thô**
| Bảng | Cột chính | Nguồn |
|---|---|---|
| `survey_cycle` | project_id, type_code, cycle_no, label, surveyed_at, surveyor, frequency, note, import_batch_id; unique (project, type, cycle_no, surveyed_at) | Form, Excel |
| `meas_position` | cycle_id, instrument_id, x_m, y_m, z_m (null được), status, raw_text, source_ref | Excel, Form, Máy |
| `meas_incl` | cycle_id, instrument_id, depth_m, a_plus, a_minus, b_plus, b_minus (tên cột chờ xác nhận), status | Máy |
| `meas_tilt` | cycle_id, instrument_id, direction (X/Y), d_upper_mm, d_lower_mm, h_upper_m, h_lower_m, status | Excel, Form |
| `meas_water` | cycle_id, instrument_id, depth_from_top_m, status | Excel, Form |
| `meas_crack` | cycle_id, instrument_id, length_mm, width_mm, elevation_m, method, status | Excel, Form |
| `import_batch` | project_id, filename, sha256, content bytea, sheets, rows_total/ok/error, errors, status | HT |
| `site_note` | project_id, instrument_id, cycle_id, kind, text, noted_at | Excel, Form |
| `reference_value` (mới) | project_id, cycle_id, instrument_id, quantity, depth_m, direction, value, unit, source_ref | Excel (cột tính, bảng tóm tắt INC) |
| `control_point_value`, `leveling_obs` (M2) | số bình sai lưới độ cao theo chu kỳ, trị đo chênh cao | Máy (HHMAPS) |

`status` của số đo: `ok`, `not_measured`, `obstructed`, `invalid`.

**Lớp 3, giá trị tính (code, lưu cache)**
| Bảng | Cột chính |
|---|---|
| `derived` | cycle_id, instrument_id, quantity, depth_m, direction, value, unit, baseline_cycle_id, previous_cycle_id, algo_version, computed_at |
| `derived_cycle` (mới) | cycle_id, quantity (trung bình, min, max, lún lệch, tốc độ), value, unit, algo_version |

**Lớp 4, đầu ra**
| Bảng | Cột chính | Nguồn |
|---|---|---|
| `alert_event` | project_id, instrument_id, cycle_id, threshold_set_id, level (1–3), quantity, value, threshold_value, unit, status (open/ack/resolved), action, dedupe_key, ack/resolved by-at | HT, người xử lý |
| `report_export` | project_id, kind (cycle/monthly), period_from/to, format, status (draft/issued/superseded), signers jsonb, content bytea (chỉ `issued`) | HT |
| `notification_log` (mới) | alert_id, channel, to, status (dry_run/sent/failed), sent_at | HT |
| `audit_log` (mới) | actor, action, table, row_key, before, after, at | HT |

Tổng sau sửa: 11 bảng giữ lại từ 0006 (bỏ `reading`) + 13 bảng mới = 24 bảng `monitor` ở M1 (không tính 3 bảng M2). Chi tiết thừa/thiếu/sai của 0006: [`PHAN_TICH_DU_LIEU.md` §7](PHAN_TICH_DU_LIEU.md).

### 3.4 Công thức và quy tắc tính
Công thức chuẩn (Δ gốc, Δ kỳ trước, vector, lún, tốc độ, nghiêng, nước) nằm ở [`PHAN_TICH_DU_LIEU.md` §3](PHAN_TICH_DU_LIEU.md). Không thêm công thức ngoài file trừ khi ghi rõ "cần khách xác nhận". Điểm vướng/mất không tham gia tính và không sinh cảnh báo.

### 3.5 Sơ đồ luồng
```
Excel 12 sheet ──▶ importer (1 profile/sheet) ──▶ xem trước + kiểm tra ──▶ meas_* + site_note + reference_value
Form (M2) ──────────────────────────────────────────────────────────────▶ meas_*
                                                                              │ (cùng transaction)
                                       calc (TypeScript, hàm thuần) ◀────────┘
                                              │
                         derived + derived_cycle (cache) ──▶ đánh giá ngưỡng ──▶ alert_event ──▶ email (dry-run)
                                              │
                               dashboard / bản đồ / biểu đồ / báo cáo PDF
```

---

## 4. Các phase

Ước lượng là **chỉ dẫn**, tính theo 1 dev + QA + ops làm song song; đổi khi khách trả lời câu hỏi (mục 7).

| Phase | Trọng tâm | Ước lượng | Tag | Trạng thái |
|---|---|---|---|---|
| Phase 0–1, 1.5 cũ | Module khoan | — | `phase-0` … `phase-1.5` | **Bỏ**, còn trong lịch sử Git |
| **M0** | Dọn nền | 1–2 ngày | `m0` | **PR #5 đang mở**, chờ duyệt |
| **M1** | MVP quan trắc cho TGKT Miền Bắc | 4 tuần | `m1` | Chưa bắt đầu |
| M2 | Nhập hiện trường, ảnh, nhiều dự án, profile inclinometer, file máy đo | 3–4 tuần | `m2` | Batch 1+2 xong (QA local pass); tag `m2` chưa |
| M3 | Cổng cho TVGS/CĐT, phân quyền theo dự án, email thật | khoảng 3 tuần | `m3` | Batch 1+2 + bugfix xong (QA local); email thật cần domain + duyệt; tag `m3` chưa |
| M4 | Thiết bị tự động | chưa ước lượng | `m4` | **HOLD** — chờ specs thiết bị (xem mục M4) |

### M0, Dọn nền (1–2 ngày)
**Việc:** gỡ code khoan; sửa kiểm tra "sẵn sàng" để đăng nhập chỉ cần 3 bảng xác thực; gỡ hai cron `iot-tick`, `daily-report`; tạo schema `monitor`; trang chủ tạm "DrillHub Quan trắc, đang xây dựng".
**Đã làm (theo PR #5, commit `92cd099`):** gỡ module khoan, đăng nhập chỉ dùng `drill.login_attempt` và `drill.revoked_session`, `/api/health/db` báo `dbOk` độc lập với bảng khoan, `vercel.json` không còn cron, thêm `/api/cron/ping`, khung upload `POST /api/import/inspect`, migration `0006_monitor_schema.sql`.
**Nghiệm thu:**
1. `bash scripts/gate.sh` xanh (tsc, lint, vitest, build).
2. Đăng nhập chạy trên DB chỉ có 3 bảng xác thực (đang là trạng thái production).
3. Không file nguồn nào còn tham chiếu bảng khoan đã xóa (test `m0.structure.test.ts`).
4. Anh Hoàng duyệt merge; Sa áp migration trên production sau khi backup; sau deploy `POST /api/auth/login` trả 200 thay vì 503 `DB_NOT_READY`.
**Việc còn lại sau khi merge:** Sa bỏ biến môi trường không còn dùng (`INGEST_API_KEY`, `DRILL_SEED_DEMO`, `DRILL_PROJECT_CODE`, `REPORT_TZ`, `IMPORT_ACCEPT_ALIASES`) khi tiện.

### M1, MVP 4 tuần
**Mục tiêu:** nạp đúng workbook của dự án Nguyễn Trãi, tính lại các số trong báo cáo tháng 7, xuất báo cáo chu kỳ và báo cáo tháng đúng mục lục I–V có khối chữ ký 3 bên, chạy song song 1–2 chu kỳ thật với bản khách đang làm tay.

**Tuần 1, schema + import**
- Sửa data model theo [`PHAN_TICH_DU_LIEU.md` §7](PHAN_TICH_DU_LIEU.md): sửa 0006 trong PR #5 (nếu chưa áp production) hoặc viết 0007; RLS, grants, test migration; không đụng `amc_*`.
- Kiểu miền (domain types) và **engine tính** (hàm thuần TypeScript) cho đỉnh tường/móng/văng chống (Δ gốc, Δ kỳ trước, vector), lún, nghiêng, nước, nứt. Test với workbook mô phỏng do script sinh ra (số bịa, gắn nhãn *synthetic*).
- Importer 12 sheet: hồ sơ cho nhóm sheet 1/3/11 (cùng form), 4, 5, 6, 7, 8, 9/10, 2 (tóm tắt); ô ngày lỗi; ghi chú "Vướng…" → `site_note`; lưu file gốc theo batch.
- Xem trước và báo lỗi theo sheet/dòng/ô; ghi vào DB khi xác nhận; seed dự án Nguyễn Trãi từ workbook thật (file không commit).
- **Nghiệm thu tuần 1:** import workbook thật thành công 11 sheet nguồn (7.1 chỉ đối chiếu); số điểm, số chu kỳ khớp bảng ở §1.4; số điểm vướng khớp 61 dòng ghi chú; 114 ô ngày INC bị đánh dấu `invalid`; test golden: NT-5, INC-01 (cực trị, đúng ô), một mốc lún, một giếng nước tính lại **trùng số cached trong Excel** trong dung sai (trừ các công thức Excel trỏ nhầm, phải liệt kê được).

**Tuần 2, dashboard, biểu đồ, cảnh báo**
- Dashboard đơn giản 1 trang: map vị trí điểm quan trắc trên nền ảnh vệ tinh (chuyển được sang bản đồ đường), marker màu theo cấp ngưỡng, bấm điểm ra popup thông số; biểu đồ inclinometer theo thời gian kèm đường ngưỡng; biểu đồ thời gian các hạng mục khác mở từ popup.
- Biểu đồ: chuỗi thời gian đỉnh tường/lún/nước/nghiêng/nứt; cực trị inclinometer theo thời gian; vector đỉnh tường.
- Ngưỡng 3 cấp có hiệu lực theo thời gian; đánh giá sau mỗi lần import/tính lại; `alert_event` + ack/resolved; luật tăng tần suất đo; email **dry-run** + `notification_log`.
- **Nghiệm thu:** với bộ ngưỡng được chọn, hệ thống sinh đúng cảnh báo cho NT-5 và INC-01 như kết luận trang 41 (xem câu hỏi ngưỡng); không cảnh báo cho hạng mục chưa có ngưỡng; dashboard < 3 s với dữ liệu 72 chu kỳ; map hiện đủ điểm trên nền vệ tinh, popup đúng thông số kỳ mới nhất; biểu đồ INC-01 có đường ngưỡng và cực trị khớp Excel (dung sai 0,5 mm, sau khi xử lý dấu âm/dương).

**Tuần 3, xuất báo cáo**
- Báo cáo chu kỳ và báo cáo tháng theo mục lục I–V (§2.9 F-81), khối chữ ký 3 bên, phụ lục đính kèm file có sẵn; xuất PDF.
- Đối chiếu từng bảng với báo cáo tháng 7 đã phát hành.
- **Nghiệm thu:** báo cáo tháng 7 sinh lại có kết luận **trùng** trang 41 (INC-01, NT-5, lún lớn nhất); số trong bảng khớp bản khách trong dung sai, **mọi chỗ lệch được liệt kê và giải thích** (lỗi chép, công thức Excel sai, làm tròn); anh Hoàng đọc PDF và xác nhận khung đúng.

**Tuần 4, chạy song song**
- Khách (hoặc anh Hoàng thay mặt) nhập 1–2 chu kỳ mới bằng đúng file Excel họ dùng; so với báo cáo họ làm tay (đo giờ công, đếm lỗi, chỉnh hồ sơ import).
- Sửa lỗi phát sinh; chốt ngưỡng; tag `m1`.
- **Nghiệm thu M1:** phụ trách quan trắc của khách nhận bản xuất là dùng được mà không phải đánh lại bảng; không lỗi nghiêm trọng (S1/S2) còn mở; chỉ số: thời gian làm báo cáo tháng giảm từ X ngày xuống vài giờ (X do khách cung cấp); cảnh báo gửi trong ngày đo.

### M2, Nhập hiện trường và mở rộng (3–4 tuần, chưa chắc)
Form nhập tay cho từng kiểu đo; nhập trên điện thoại kể cả mất sóng; ảnh vết nứt; nhiều dự án; profile inclinometer theo độ sâu từ file đầu đo; file toàn đạc và HHMAPS; ổn định mốc cơ sở; máy đo và hiệu chuẩn. **Nghiệm thu:** nhập một chu kỳ đầy đủ không qua Excel, kết quả khớp bản Excel của khách; import file đầu đo tạo cùng cực trị với bảng tóm tắt khách đưa.

### M3, Cổng cho TVGS/CĐT (khoảng 3 tuần)
Tài khoản thật, phân quyền theo dự án, cổng xem mặt bằng, chuỗi thời gian, cảnh báo; email thật tới người ngoài khi có domain và được duyệt. **Nghiệm thu:** TVGS đăng nhập chỉ thấy dự án của mình, tải báo cáo đã phát hành, không sửa được dữ liệu.

### M4, Thiết bị tự động — HOLD (chờ specs từ khách)

Quyết định 28/11/2026: **chưa làm**. Không bịa giao thức/thiết bị. Trước khi thiết kế cần客户提供 đủ:

1. **Thiết bị**: hãng / model (inclinometer tự ghi, mực nước, crack meter…), datasheet nếu có.
2. **Giao thức & chiều**: thiết bị đẩy (HTTP webhook / MQTT / …) hay server kéo (poll API hãng).
3. **Xác thực**: API key / Bearer token / MQTT credentials (không commit secret).
4. **Payload mẫu**: 1 bản tin JSON/CSV thật (số có thể thay bằng số mô phỏng), đơn vị, timestamp, mã điểm.
5. **Tần suất & số lượng điểm**, có cần lưu số đọc thô riêng không.

Khi có specs: làm theo quy trình đợt (mục 5.1). Dev từng việc trên `feat/m4-…`, mở PR vào `release/m4` (không vào `main`); migration (schema `monitor`, không đụng `amc_*`/bảng `drill` business) → API ingest có xác thực + idempotency → UI giám sát trạng thái thiết bị. Nga test local từng PR; hết đợt chạy regression trên preview. Lead trình anh Hoàng duyệt **một lần** merge vào `main`, rồi Sa mới deploy production, chạy migration và smoke test.
### Việc cố ý không làm trong M0–M1
- Không phát triển thêm module khoan; không áp migration 0005.
- Không force-push để xóa hash mật khẩu cũ trong lịch sử, trừ khi anh Hoàng quyết.
- Không commit Excel/PDF của khách.
- Không bật email thật cho người ngoài, chưa có domain Resend.
- Không tự bịa ngưỡng cho nước ngầm, vết nứt, dầm sàn, văng chống.
- Không làm 3D, AGS4, AI tóm tắt, OCR phụ lục.
- Không xây kết nối IoT quan trắc cho đến khi biết khách có thiết bị tự ghi.

---

## 5. Mô hình vận hành của team

Đội: **Hoàng** (lead, duyệt merge vào `main`), **Thọ** (Dev), **Nga** (Test/QA), **Sa** (Ops: Supabase, Vercel, env). Lead điều phối và báo cáo.

Quy tắc cứng không đổi: **merge vào `main` cần anh Hoàng duyệt**; **xóa dữ liệu trên production cần anh Hoàng duyệt rõ ràng** (lead chuyển nguyên văn lệnh cho Sa, không suy diễn phạm vi); **không commit file khách (Excel/PDF)**; **không đụng bảng `amc_*`**.

### 5.1 Quy trình theo đợt (áp dụng từ 29/11/2026)

Không còn vòng **Dev → Test → Deploy** sau mỗi phase. Deploy sau từng phase gần như không thêm thông tin (Nga đã test được trên máy) nhưng tốn token vì Sa phải đi một vòng build, kiểm tra và báo cáo. Từ 29/11/2026, team làm theo **đợt**:

1. **Gộp 2–3 phase thành một đợt.** Thọ code từng phase trên nhánh feature riêng (`feat/…` hoặc `fix/…`) và mở PR vào nhánh tích hợp `release/<milestone>` (ví dụ `release/m1`), **chưa vào `main`**.
2. **Nga test trên máy** ngay khi mỗi PR vào được nhánh release: unit test, typecheck, chạy app với DB test. Lỗi trả **thẳng về Thọ**, không đi vòng qua Sa.
3. **Hết đợt**, Nga chạy một vòng regression đầy đủ trên bản **Vercel preview của nhánh release**. Bản này tự build khi push, không cần Sa. (Nếu Deployment Protection chặn preview thì Sa mới cấp bypass tạm, thu hồi khi xong đợt.)
4. Khi đã xanh hết, lead trình anh Hoàng duyệt **một lần** merge `release/<milestone>` vào `main`. Sau khi được duyệt, Sa làm **một** việc: deploy production, chạy migration (sau backup) và smoke test (`/api/health`, `/api/health/db`, đăng nhập).

**Tiết kiệm token:**
- Sa **chỉ** được gọi khi đụng env, migration hoặc lúc release. Không tham gia vòng test từng PR, không deploy sau mỗi phase.
- Báo cáo của Thọ / Nga / Sa (và các bot) **ngắn gọn**: chỉ nêu kết quả và lỗi.
- Báo cáo cho anh Hoàng khi **xong đợt** hoặc khi **bị chặn**, không báo mỗi giờ.

### 5.2 Dev (Thọ, hoặc agent Opencode)
- Mỗi việc một nhánh `feat/<mã>-<mô tả>` hoặc `fix/…`, cắt từ nhánh `release/<milestone>` đang mở (hoặc từ `main` nếu chưa có nhánh release của đợt). **Không push vào `main`.** Mở PR vào `release/<milestone>` cho mọi thay đổi code của đợt; bot được phép push nhánh và mở PR mà không cần hỏi.
- PR vào `main` chỉ mở khi hết đợt, từ nhánh `release/<milestone>`, do lead trình anh Hoàng duyệt.
- Trước mỗi push: `bash scripts/gate.sh` (tsc + lint + vitest + build) xanh.
- Test: hàm tính viết thuần và có test đơn vị; importer có test theo từng hồ sơ sheet; test tích hợp trên Postgres 17 cục bộ cho migration và truy vấn.
- Thay đổi schema: file migration đánh số mới, **additive + idempotent**, có test chạy hai lần. Migration không tự chạy trên production: Sa chạy sau khi anh Hoàng duyệt merge đợt vào `main`.
- Không đưa số liệu thật vào test thường; test dùng workbook mô phỏng; test golden cần file thật chỉ chạy khi có `PILOT_XLSX_PATH`.

### 5.3 Test (Nga)
- Mỗi phase có **test plan** bằng `docs/qa/TESTPLAN-<phase>.md` (phạm vi, ca kiểm thử, dữ liệu, tiêu chí qua/rớt) trước khi Dev kết thúc phase.
- **Test local ngay khi PR vào release:** unit test, typecheck, chạy app với DB test. Bug trả thẳng về Thọ, không qua Sa.
- **Golden-file:** so số tính bằng code với số của khách (Excel/báo cáo), dung sai ghi rõ:
  - INC-01 −94,29 mm tại −0,5 m (đợt đo chung 31/07/2026; chấp nhận khác dấu theo quy ước, đã ghi trong câu hỏi khách);
  - NT-5 ≈ 82,0 mm (dung sai 0,5 mm; Excel lệch khoảng 0,2 mm);
  - D9 (M9 trong Excel) lún lớn nhất −8,78 mm;
  - với mỗi công thức Excel trỏ nhầm tìm được: test xác nhận hệ thống ghi "Excel khác tính lại" và **không** lặp lại lỗi.
- Ma trận kiểm thử import: file đúng, file lỗi ô ngày, số lặp, thiếu điểm, trùng batch, file > 4 MB, không phải .xlsx.
- **Regression hết đợt trên preview:** chạy trên Vercel preview của nhánh `release/<milestone>` (tự build khi push, không cần Sa): đăng nhập, import, dashboard, cảnh báo, xuất báo cáo. Dữ liệu test gắn tiền tố rõ (ví dụ `E2E-TEST-NGA`). Xóa dữ liệu test **chỉ khi anh Hoàng duyệt** nếu trên production.
- **Độ nghiêm trọng:** S1 sai số liệu hoặc mất dữ liệu hoặc lộ dữ liệu/bí mật (chặn merge vào release/`main`); S2 sai chức năng chính hoặc sai báo cáo (chặn phát hành đợt, không deploy); S3 lỗi phụ có cách tránh; S4 giao diện/văn bản. Bug ghi đủ: bước tái hiện, kỳ vọng, thực tế, môi trường, commit.

### 5.4 Ops (Sa)
- **Phạm vi:** chỉ tham gia khi đụng **env**, **migration**, hoặc **lúc release** (một lần deploy production + smoke test sau khi anh Hoàng duyệt merge đợt). Không tham gia test từng PR và không deploy sau mỗi phase.
- **Môi trường:** local (Postgres 17 cục bộ hoặc `DATA_SOURCE=memory`), preview (tự build khi push nhánh/PR, gồm nhánh `release/<milestone>`), production (`drillhub-nu.vercel.app`, Vercel `drillhub`). Production và preview đang **dùng chung** database Supabase: cẩn thận khi áp migration.
- **Migration:** chỉ chạy sau khi anh Hoàng duyệt merge đợt vào `main`; trước đó kiểm tra trên Postgres cục bộ (`bash scripts/test-migrations.sh`); chạy bằng `DIRECT_URL` (session pooler :5432).
- **Backup trước mọi thao tác phá hủy** (drop, delete, truncate, đổi cột): `pg_dump` schema liên quan, kiểm tra khôi phục thử vào schema tạm, ghi sha256; file ở `/workspace/shared/drillhub/backup/`, quyền 600, **ngoài Git**.
- **Xóa dữ liệu trên production cần anh Hoàng duyệt rõ ràng**, lead chuyển nguyên văn lệnh cho Sa; không suy diễn phạm vi.
- **Vercel preview bypass:** mặc định không cần (preview tự build). Chỉ cấp khi Deployment Protection chặn Nga chạy regression hết đợt; ghi biến vào `/workspace/secrets/` (không vào Git), **thu hồi khi xong đợt**; kiểm tra danh sách bypass sau mỗi đợt (hiện `drillhub` có 0 bypass).
- **Secrets:** chỉ trong Vercel env và `/workspace/secrets/`; Git chỉ có tên biến (`.env.example`). Mật khẩu demo không nằm trong repo.
- **Giám sát:** `/api/health` (public, không mở DB), `/api/health/db` (public chỉ `{ok}`; chi tiết cần Bearer `CRON_SECRET`); kiểm tra sau mỗi deploy production (một lần mỗi đợt).

### 5.5 Lead
- Báo cáo tiến độ khi **xong đợt** hoặc khi team **bị chặn**; không báo mỗi giờ.
- **Duyệt merge vào `main`** (anh Hoàng): **một lần mỗi đợt**, sau khi Nga regression preview xanh. PR docs cũng cần duyệt.
- Quyết định cấu hình test/preview; chốt ngưỡng và câu hỏi khách; quyết định gom những phase nào vào một đợt.
- Quản lý quyền: không để file khách vào Git; xác nhận phạm vi mọi thao tác phá hủy.

### 5.6 Definition of Done
- Một **phase / PR** trong đợt xong khi: (1) code + test + migration (nếu có) trong PR vào `release/<milestone>`, `gate.sh` xanh; (2) có test cho hành vi mới, golden test nếu đụng công thức; (3) Nga đã test local theo test plan, không còn S1/S2 của phạm vi đó; (4) cập nhật tài liệu liên quan (`PLAN_TONG_THE.md`, `ENV.md`, `DECISIONS.md`); (5) không secret, không file khách trong diff.
- Một **đợt** xong khi thêm: (6) Nga đã regression đầy đủ trên preview của nhánh release, không còn S1/S2 của đợt; (7) lead/anh Hoàng duyệt merge `release/<milestone>` vào `main`; (8) nếu có thay đổi DB/production: Sa đã backup, áp migration, deploy và smoke test.

### 5.7 Git flow và tag
- `main` luôn triển khai được; chỉ merge qua PR được anh Hoàng duyệt (merge commit, không force-push). Merge vào `main` theo đợt, từ nhánh `release/<milestone>`.
- Nhánh việc: `feat/…`, `fix/…`, `docs/…`, `ops/…`. Nhánh tích hợp: `release/<milestone>` (ví dụ `release/m1`) gom 2–3 phase của một đợt. Không push thẳng lên `main`. Tên commit ngắn, tiếng Anh hoặc Việt đều được, kèm mã F-xx nếu có.
- Tag có chú thích mỗi hết milestone đã phát hành: `m0`, `m1`… (các tag cũ `phase-0` … `phase-1.5` giữ nguyên).
- Danh tính commit: `Trần Trọng Hoang - Steve Chen <103835762+hoang89210@users.noreply.github.com>` (cấu hình trên máy bot).

---

## 6. Hướng dẫn cho agent code (Opencode)

Bạn là một agent code bên ngoài nhận việc tối nay. Tài liệu này và `docs/PHAN_TICH_DU_LIEU.md` là toàn bộ ngữ cảnh. Đọc cả hai trước khi code.

### 6.1 Lấy code
Repo **private**: cần được cấp quyền GitHub (anh Hoàng đăng nhập `gh auth login` hoặc cấp token/invite).
```bash
git clone https://github.com/hoang89210/drillhub.git
cd drillhub
git fetch --all --prune
gh pr list --state all          # xem PR #4 (docs), PR #5 (M0)
git checkout docs/plan-quan-trac-tgktmb      # đọc tài liệu kế hoạch (nhánh của PR #4)
```
**Chọn nhánh nền để code** (quy trình đợt, mục 5.1):
- Cắt từ nhánh `release/<milestone>` đang mở của đợt (ví dụ `release/m1`); nếu chưa có thì cắt từ `main` (sau `git pull`) và nhờ lead tạo `release/<milestone>` nếu đây là đầu đợt.
- Mở PR vào `release/<milestone>`, **không** vào `main`.
- **Không push vào `main`.** Chỉ push nhánh của bạn và mở PR; anh Hoàng duyệt merge vào `main` một lần khi hết đợt.

### 6.2 Cài và chạy local
Yêu cầu Node ≥ 20 (đã thử với Node 24).
```bash
npm install
cp .env.example .env.local        # mọi biến đều tùy chọn khi chạy local
npm run dev                       # http://localhost:3000, DATA_SOURCE=memory (chưa có dữ liệu quan trắc)
bash scripts/gate.sh              # tsc + lint + vitest + build; chạy trước mỗi push
bash scripts/test-migrations.sh   # kiểm tra migration trên Postgres 17 cục bộ (cần quyền sudo postgres)
```
Đăng nhập local: tài khoản `admin@demo`, `manager@demo`, `viewer@demo`; **mật khẩu không có trong repo**. Cách đơn giản: tạo hash riêng và đặt vào `DEMO_USERS_JSON` trong `.env.local` (không commit):
```bash
node -e "const c=require('crypto');const pw=process.argv[1];const s=c.randomBytes(16);const h=c.scryptSync(pw,s,32,{N:16384,r:8,p:1});console.log(['scrypt',16384,8,1,s.toString('base64'),h.toString('base64')].join('\$'))" 'mat-khau-cua-ban'
# DEMO_USERS_JSON=[{"email":"admin@local","role":"admin","displayName":"Dev","passwordHash":"<chuỗi vừa tạo>"}]
```
**Chạy với dữ liệu quan trắc** cần Postgres cục bộ (ví dụ Docker `postgres:17`): tạo role `drill_app` (login, mật khẩu cục bộ), áp `supabase/migrations/0006_monitor_schema.sql` (và migration mới của bạn), rồi trong `.env.local` đặt `DATA_SOURCE=postgres`, `DATABASE_URL=postgres://drill_app:<mật khẩu>@127.0.0.1:5432/<db>`, `SESSION_SECRET=<≥32 ký tự ngẫu nhiên>`. Nếu thiếu 3 bảng xác thực của schema `drill`, đăng nhập vẫn chạy (bộ giới hạn đăng nhập và thu hồi phiên tắt, `/api/health/db` báo `migration0004=false`).

### 6.3 Biến môi trường (chỉ tên, không giá trị)
Xem `.env.example` và `docs/ENV.md` trên nhánh M0.
`DATA_SOURCE`, `DATABASE_URL`, `DIRECT_URL`, `DB_SCHEMA` (schema của bảng xác thực, mặc định `drill`; dữ liệu quan trắc luôn ở `monitor`), `SESSION_SECRET`, `CRON_SECRET`, `DEMO_USERS_JSON`, `TRUST_PROXY`, `EMAIL_DRY_RUN`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM`, `REPORT_RECIPIENTS_FALLBACK`, `APP_URL`.
Biến tùy chọn thêm cho test golden (bạn tự thêm vào `.env.example`, không giá trị): `PILOT_XLSX_PATH` (đường dẫn file Excel thật trên máy bạn; test golden chỉ chạy khi có).
**File Excel và PDF thật:** xin anh Hoàng chuyển riêng (không qua Git); để ở `private/` (đã nằm trong `.gitignore`). Không có file thì dùng workbook mô phỏng.

### 6.4 Code nằm ở đâu
| Đường dẫn | Nội dung |
|---|---|
| `src/app/(app)/` | Trang sau đăng nhập (M0: trang chủ tạm; thêm dashboard, import, báo cáo ở đây) |
| `src/app/api/` | API: `auth/login`, `auth/logout`, `health`, `health/db`, `cron/ping`, `import/inspect` (khung upload) |
| `src/lib/auth/` | Phiên, vai trò (`admin` / `manager` / `viewer`), người dùng demo |
| `src/lib/data/` | Kết nối Postgres (`pg.ts`), lỗi, kiểm tra DB, kho xác thực |
| `src/lib/ingest/` | `fileGuard.ts` (4 MB, magic bytes, zip-bomb), `workbook.ts` (nạp exceljs): **chỗ đặt hồ sơ import 12 sheet** |
| `src/lib/monitor/` | `schema.ts` (danh sách bảng), `server.ts`, `status.ts`: **chỗ đặt engine tính và truy vấn quan trắc** (gợi ý `src/lib/monitor/calc/`) |
| `src/lib/email/send.ts` | Gửi email, mặc định dry-run |
| `supabase/migrations/` | Migration SQL (`0001`–`0004` xác thực; `0006` schema `monitor`) |
| `tests/` | Vitest; `tests/fixtures/` cho dữ liệu mô phỏng |
| `scripts/gate.sh`, `scripts/test-migrations.sh` | Cổng trước push; kiểm tra migration |
| `docs/` | Tài liệu (file này, `PHAN_TICH_DU_LIEU.md`, `ENV.md`, `DECISIONS.md`) |

### 6.5 Các việc đầu tiên, theo thứ tự
Mỗi việc một PR nhỏ. Nghiệm thu bằng test.
1. **T0, làm quen:** đọc hai file tài liệu; chạy `gate.sh` xanh trên nhánh nền; ghi lại điều chưa rõ vào PR mô tả (đừng đoán số liệu).
2. **T1, sửa data model:** theo `PHAN_TICH_DU_LIEU.md` §7: thay `reading` bằng 5 bảng `meas_*`; thêm `project_party`, `standard_ref`, `instrument_baseline`, `derived_cycle`, `reference_value`, `notification_log`, `audit_log`; thêm cột còn thiếu; bỏ `survey_cycle.is_baseline`. Nếu PR #5 chưa merge thì sửa thẳng `0006`, ngược lại viết `0007` (additive, idempotent, chạy 2 lần không lỗi). Cập nhật `MONITOR_TABLES` và `scripts/test-migrations.sh`. **Chỉ chuẩn bị migration; không áp lên production** (Sa áp sau khi anh Hoàng duyệt, có backup).
3. **T2, engine tính:** hàm thuần trong `src/lib/monitor/calc/` theo công thức ở §3 của `PHAN_TICH_DU_LIEU.md`; test đơn vị bằng workbook mô phỏng (script `scripts/gen-fixture.ts` sinh số **bịa**, gắn nhãn synthetic). Phải xử lý: gốc theo điểm, Δ kỳ trước theo mã điểm, điểm vướng/mất, gốc đặt lại.
4. **T3, importer sheet 1/3/11** (tọa độ X/Y/Z): đọc số đo + mốc khống chế + ngưỡng + ghi chú "Vướng…"; bỏ qua cột công thức nhưng đọc giá trị cached để đối chiếu; xem trước + kiểm tra (F-31..F-36).
5. **T4, importer sheet 4, 5, 6, 7, 8, 9/10, rồi 2** (tóm tắt INC; ô ngày lỗi → `invalid` + giữ chuỗi gốc).
6. **T5, ghi DB + tính lại:** ghi `meas_*`, tính `derived`/`derived_cycle` trong cùng transaction, `audit_log`; nút "Tính lại toàn dự án".
7. **T6, ngưỡng và cảnh báo:** `threshold_set` có hiệu lực theo thời gian + điều kiện; sinh `alert_event`; email dry-run (F-50..F-54). **Không tự điền ngưỡng cho hạng mục chưa có**; riêng đỉnh tường chưa chốt giữa 40/66/133,5 và 70/100/140: cho cấu hình được, **không** hard-code một bộ.
8. **T7, dashboard, bản đồ, biểu đồ** (F-60, F-61, F-66 vệ tinh, F-64 inclinometer, F-63, F-62; F-65 để sau). Giữ đơn giản theo yêu cầu anh Hoàng.
9. **T8, báo cáo chu kỳ và báo cáo tháng PDF** theo mục lục I–V và chữ ký 3 bên (F-80..F-85).
Sau mỗi việc: cập nhật mục 8 (nhật ký) của file này.

### 6.6 Luật bắt buộc
- **Không đưa file khách (Excel, PDF, ảnh, số thật) vào Git.** `.gitignore` đã chặn `private/`, `*.pdf`, `*.xlsx` (trừ `tests/fixtures/synthetic/`). Không dán số thật vào test, tài liệu hay commit message. Số bịa phải gắn nhãn synthetic.
- **Không đụng bảng `amc_*`** và không viết migration nhắc đến chúng. Không thay đổi schema `drill` ngoài 3 bảng xác thực.
- **Mở PR vào `release/<milestone>`, không push vào `main`.** Không tự merge vào `main`; chờ anh Hoàng duyệt một lần khi hết đợt.
- Không áp migration lên production, không xóa dữ liệu production, không bật email thật (`EMAIL_DRY_RUN` giữ `true`).
- Không commit secret; `.env*` chỉ có `.env.example` (tên biến). Không service key ở client.
- Không bịa công thức hoặc ngưỡng: nếu thiếu, ghi vào mục câu hỏi và để cấu hình được.
- Next.js 16 khác kiến thức quen: đọc `node_modules/next/dist/docs/` trước khi dùng API.
- Một nguồn sự thật: sửa thiết kế thì sửa `docs/PLAN_TONG_THE.md` hoặc `docs/PHAN_TICH_DU_LIEU.md` trong cùng PR.

---

## 7. Rủi ro và câu hỏi mở

### 7.1 Rủi ro
| Rủi ro | Mức | Cách xử lý |
|---|---|---|
| Không có số thô cho đỉnh tường, INC, lún (chỉ kết quả đã xử lý) | Cao | Câu hỏi 1–3 (nhóm A) trong `PHAN_TICH_DU_LIEU.md` §8; M1 nhập số đã xử lý, thiết kế sẵn `meas_incl` và `leveling_obs` cho số thô |
| Ngưỡng tường vây chưa chốt | Cao | Cấu hình được, chưa hard-code; câu 1 bên dưới |
| Công thức Excel trỏ nhầm làm số cached khác số tính lại | Trung bình | Đối chiếu và liệt kê chỗ lệch, hỏi khách số nào là số chính thức |
| Ô inclinometer bị Excel đổi thành ngày (114 ô) không phục hồi chắc chắn được | Trung bình | Đánh dấu `invalid`, nhập lại từ phần mềm đầu đo |
| Production và preview dùng chung DB | Trung bình | Migration additive; Sa backup; E2E dùng dữ liệu có tiền tố |
| Vercel Hobby: cron 1 lần/ngày; hàm có giới hạn thời gian | Trung bình | Import chạy theo batch nhỏ, tính lại theo điểm; cron chỉ việc hằng ngày |
| `import_batch.content` lưu workbook ~3 MB sát giới hạn 4 MB | Thấp | M2 chuyển Supabase Storage |
| Sinh PDF trên Vercel Hobby | Trung bình | Chọn thư viện nhẹ ở tuần 3, thử sớm bằng một trang |
| Hash mật khẩu cũ còn trong lịch sử Git | Thấp (mật khẩu đã vô hiệu) | Xóa cần force-push: chờ anh Hoàng quyết |
| Chưa có domain Resend nên không gửi email thật | Thấp | Dry-run; M3 |
| Agent ngoài thiếu ngữ cảnh, tự bịa số | Trung bình | Tài liệu này; luật §6.6; test golden do Nga duyệt |

### 7.2 Chín câu hỏi cho khách (giữ từ plan cũ; câu 1 **chưa được trả lời**)
1. Ngưỡng đỉnh tường vây đang áp dụng là **40 / 66 / 133,5 mm** (Excel) hay **70 / 100 / 140 mm** (báo cáo tháng 7)? Có đổi theo giai đoạn đào không? **Chưa trả lời.** (Dữ kiện: kết luận báo cáo khớp bộ 70/100/140.)
2. Nước ngầm, vết nứt tường, vết nứt dầm sàn, hệ văng chống: ngưỡng bao nhiêu? Ai ban hành (TVTK)? Ngưỡng lún công trình chính 5/8/10 cm áp cho điểm nào?
3. Mốc lún trong PDF là D9, trong Excel là M1–M18: đổi tên hay hai bộ mốc khác nhau? (Phụ lục báo cáo dùng D1–D18; nhiều khả năng cùng một bộ.)
4. Đội đo nhập tay vào workbook, hay xuất từ phần mềm máy toàn đạc / thủy chuẩn (HHMAPS 2019) / đầu đo inclinometer? Có file thô nào khác không?
5. Báo cáo chu kỳ gửi ai, Word hay PDF, ai ký? Báo cáo tháng có bắt buộc đúng 74 trang và đúng phụ lục bình sai không?
6. Kingpost (168 vị trí, 4 chu kỳ) và dầm sàn B1/B2 có đưa vào báo cáo tháng không (không có trong mục lục tháng 7)?
7. Hệ văng chống dùng lưới tọa độ nào? Có file quy đổi sang VN-2000 không?
8. Khách đang quan trắc bao nhiêu công trình song song? Có muốn xem nhiều dự án trong M1 không, hay chỉ Nguyễn Trãi?
9. Tên sản phẩm có giữ "DrillHub", khi không còn làm khoan?

### 7.3 Câu hỏi mới từ lần đọc công thức
13 câu mới (nhóm A–C, số 1–13) ở [`PHAN_TICH_DU_LIEU.md` §8](PHAN_TICH_DU_LIEU.md): số thô nằm ở đâu (toàn đạc, inclinometer, thủy chuẩn), quy ước dấu và hướng A/B, gốc theo điểm và đặt lại gốc, hằng 120000, ngưỡng áp lên f/ε/Δε, ô ngày lỗi, số lặp, tọa độ nhảy, lệch 0,2 mm của NT-5.

### 7.4 Quyết định chờ anh Hoàng
- Duyệt merge PR #4 (tài liệu), PR #5 (M0). Thứ tự: PR #5 trước để sửa đăng nhập production.
- Cho Sa áp migration `monitor` trên production (sau backup).
- Force-push xóa hash mật khẩu cũ: có hay không.
- Resend: cung cấp domain.
- AMC PR #5 (repo khác) vẫn chờ duyệt, ngoài phạm vi tài liệu này.

---

## 8. Hiện trạng và nhật ký thay đổi

### 8.1 Hiện trạng 27/11/2026
- **Sản phẩm:** đã bỏ hẳn module khoan. Hướng mới: quan trắc cho TGKT Miền Bắc.
- **Production:** `https://drillhub-nu.vercel.app`. Schema `drill` chỉ còn `app_user` (0 dòng), `revoked_session`, `login_attempt`; 14 bảng khoan đã xóa lúc 17:22 ICT, backup `/workspace/shared/drillhub/backup/drill-20261127-1022.sql` (321 KB, 801 dòng / 17 bảng, sha256 `faff85f9…cbce`, ngoài Git); `amc_*` không đổi; bypass preview đã thu hồi (0 bypass).
- **Đăng nhập production hỏng:** `POST /api/auth/login` trả 503 `DB_NOT_READY` vì kiểm tra sẵn sàng còn chờ bảng khoan cũ. Sửa trong PR #5. Cron `iot-tick` và `daily-report` sẽ báo lỗi hằng ngày đến khi M0 lên. `/login`, `/api/health`, `/api/health/db` vẫn 200.
- **PR:** #1, #2 đã merge; #3 đã đóng; **#4** (tài liệu này) đang mở, chờ duyệt; **#5** (M0, Thọ, commit `92cd099`: gỡ khoan, sửa kiểm tra sẵn sàng, gỡ cron, migration `0006_monitor_schema.sql`, trang chủ tạm) đang mở, chờ duyệt.
- **Team:** Sa đã xóa dữ liệu khoan production; Thọ đã mở PR #5 (M0); routine báo cáo tiến độ mỗi giờ đã bật lại. Việc M1 chưa giao: chờ anh Hoàng chốt kế hoạch này và câu hỏi ngưỡng.
- **Tag:** `phase-0`, `phase-0.1`, `phase-0.2`, `phase-1`, `phase-1.1`, `phase-1.5` (lịch sử); `m0` chưa tạo.

### 8.2 Nhật ký
| Ngày (ICT) | Nội dung |
|---|---|
| 27/11 16:57 | Anh Hoàng tạm dừng team; ghi `NHAT_KY.md` |
| 27/11 17:10 | Quyết định: bỏ hẳn module khoan, build mới theo quan trắc (PR #4 bản pivot) |
| 27/11 17:22 | Sa xóa 14 bảng khoan trên production sau backup; đăng nhập production 503 |
| 27/11 17:29 | Thọ mở PR #5 (M0) |
| 27/11 (tối) | Viết `PLAN_TONG_THE.md` và `PHAN_TICH_DU_LIEU.md` (đọc công thức 12 sheet, thiết kế lại data model 4 lớp, đối chiếu 0006); `plan.md` thành con trỏ |
| 27/11 (M1 T1) | Nhánh `feat/t1-monitor-schema`: đưa migration `0006_monitor_schema.sql` đã sửa vào `main` (24 bảng, bỏ `reading`, 5 bảng `meas_*`, gốc theo điểm, `derived_cycle`, `reference_value`, `audit_log`, `notification_log`), cập nhật test cấu trúc + `scripts/test-migrations.sh`. Chưa áp production. |
| 27/11 (M1 T2) | Nhánh `feat/t2-calc-engine`: engine tính thuần (`src/lib/monitor/calc/`) cho Δ theo điểm, vector, lún + tốc độ + tổng hợp chu kỳ, nghiêng, nước, nứt, cực trị INC; fixture synthetic và 42 test xanh. Không dùng số khách, không tự bịa mẫu số 120000. |
| 27/11 (M1 T3) | Nhánh `feat/t3-importer-position`: profile chung cho sheet 1/3/11 (đọc X/Y/Z, mốc khống chế, ngưỡng cm→mm, ghi chú Vướng, giá trị cached để đối chiếu), cảnh báo số lặp/tọa độ nhảy. Golden test chạy với `PILOT_XLSX_PATH` (file khách không vào Git). |
| 27/11 (M1 T4) | Nhánh `feat/t4-importer-other`: thêm profile sheet 2 (INC tóm tắt, 114 ô ngày → `invalid`), 4 (nghiêng cẩu), 5 (lún), 6 (vết nứt tường), 7 (nước, trích cao độ đỉnh ống từ công thức), 8 (kingpost), 9/10 (dầm sàn); bỏ qua 7.1; dispatcher nhận diện cả 12 sheet (đã thử với workbook thật). |
| 27/11 (M1 T5) | Nhánh `feat/t5-db-write`: `buildImportPlan` (SQL theo khóa tự nhiên, không cần id trước) + `importWorkbook` ghi import_batch/meas_*/derived/audit trong MỘT transaction; `recalculateProject` xóa cache và tính lại từ số thô. Golden test dựng plan từ workbook thật. |
| 27/11 (M1 T6) | Nhánh `feat/t6-alerts`: engine ngưỡng 3 cấp (hiệu lực theo thời gian, điều kiện H, đổi đơn vị cm→mm, dedupe), ghi `alert_event` + `notification_log` dry-run, audit; email thật vẫn tắt. |
| 27/11 (M1 T7) | Nhánh `feat/t7-dashboard`: API `/api/monitor/summary`, dashboard 1 trang với map MapLibre (ảnh vệ tinh Esri ↔ OSM), marker màu theo cấp, popup thông số, biểu đồ ECharts theo thời gian + đường ngưỡng; lat/lon sinh từ VN-2000 bằng code. |
| 27/11 (M1 T8) | Nhánh `feat/t8-reports`: dựng dữ liệu báo cáo I–V/chữ ký 3 bên từ cùng nguồn tính, xuất PDF bằng `pdfkit` chạy trực tiếp trên Node (không headless browser; font tiếng Việt qua `REPORT_FONT_PATH`), API `/api/monitor/report`. |
| 27/11 (M1 T9/T11) | Nhánh `feat/t9-t11-apis`: API `POST /api/monitor/import` (parse→ghi→đánh giá ngưỡng), `POST /api/monitor/thresholds` (cấu hình ngưỡng có nguồn, không tự bịa), `POST /api/monitor/alerts/[id]` (ack/resolve + audit). Chưa chạy song song với khách — cần lead điều phối. |
| 27/11 (M1 QA) | Nhánh `feat/qa-m1-testplan`: TESTPLAN + RESULTS; golden NT-5 / INC-01 / M9 / Excel-mismatch **PASS** (31/31 qua `scripts/qa-run-m1.mts`); E2E **local PASS 10/10** (`supabase start` + dev server, không deploy); sửa 10 bug S1/S2 phát hiện khi E2E. E2E production/preview vẫn BLOCKED; tag `m1` HOLD chờ chốt ngưỡng. |
| 27/11 (M2 batch 1) | Nhập tay 9 loại đo (`/entry`, `POST /api/monitor/measurements`) + nhiều dự án (`/projects`, API list/create, dashboard/entry nhận `?projectId=`). Unit + build xanh; E2E local **14/14**. Không deploy. Batch sau: ảnh/offline, profile INC, file máy. |
| 27/11 (M2 batch 2 — DEV only) | Migration 0007 (`attachment`, `leveling_obs`, `control_point_value`, seed type `leveling`); ảnh vết nứt + offline queue (`/entry/field`, `src/lib/offline/queue.ts`); profile INC theo độ sâu (hệ số hiệu chuẩn do người dùng nhập, không tự bịa); CSV toàn đạc/bình sai; API HHMAPS + equipment. **Chưa chạy test** — chờ đổi model QA. |
| 27/11 (M2 batch 2 — QA) | Test xong: tsc/lint/build PASS; 0007 → 27 bảng; golden 31/31; E2E local **23/23** (ảnh, INC scale/no-scale, equipment, leveling, CSV). Fix lint import + setState-in-effect. Merge `main` sau QA. Không deploy. |
| 28/11 (M3 batch 1 — DEV) | Migration 0008 (`monitor.project_member`); login ưu tiên `drill.app_user` (scrypt), API users/members, scope dự án theo session (viewer chỉ dự án được gán) trên summary/report/instruments; cổng `/portal`, quản lý `/access`. **Chưa test** — chờ đổi model QA. Email thật vẫn tắt. |
| 28/11 (M3 batch 1 — QA) | tsc/lint/build PASS; 0008 → 28 bảng; E2E local **34/34** (user thật, portal scope, 403 cross-project). Filter projects API theo membership. Merge `main`. Không deploy; email thật vẫn tắt. |
| 28/11 (M3 batch 2 — DEV) | Phát hành báo cáo (`report_export` issued/superseded, bytes + sha256 + chữ ký 3 bên), API list/download/send, gửi email qua Resend **mặc định dry-run** + `notification_log`, UI `/reports` và widget trong `/portal`. **Chưa test** — chờ model QA. |
| 28/11 (M3 batch 2 — QA) | tsc/lint/build PASS; E2E local **42/42** (issue/supersede/download/send dry-run/403). Fix attachment ON CONFLICT(id). Merge `main`. Email thật vẫn tắt. Không deploy. |
| 28/11 (M3 bugfix — QA) | 3 batch xong: map worker public (hết "1 Issue"), biểu đồ có data, filter kỳ, nhập Excel (dryRun preview), font PDF Geist. Gate + golden 31/31 + E2E **46/46**. Merge `main`. Không deploy. |
| 28/11 (M3 incl dashboard — QA) | Ẩn điểm không có số liệu mặc định + filter loại đo; thêm `/inclinometer` (profile A/B theo độ sâu, so sánh kỳ, cực trị khi có scale). Gate + golden + E2E **48/48**. Không deploy. |
| 28/11 (M4 — HOLD) | Chuyển M4 sang làm sau: chờ khách cung cấp hãng/model, giao thức, xác thực, payload mẫu, tần suất. Không bịa thiết bị/giao thức, không code M4 lúc này. |
| 27/11 (lead duyệt) | Anh Hoàng duyệt merge stack M1 (T1–T9 + QA) vào `main` bằng merge commit. **Chưa deploy**: chưa áp migration production, chưa deploy Vercel; DIRECT_URL / VERCEL_TOKEN chưa được set trong shell. |
| 29/11 | Anh Hoàng duyệt quy trình theo đợt (tiết kiệm token): gộp 2–3 phase thành một đợt; Thọ mở PR vào `release/<milestone>` (không vào `main`); Nga test local từng PR, hết đợt regression trên Vercel preview (tự build, không cần Sa); xanh hết thì lead trình duyệt **một lần** merge vào `main`, rồi Sa mới deploy production + migration + smoke test. Sa chỉ tham gia khi đụng env, migration hoặc lúc release. Báo cáo ngắn (kết quả + lỗi); báo anh Hoàng khi xong đợt hoặc khi bị chặn, không báo mỗi giờ. Ghi vào mục 5 và `AGENTS.md`. |
