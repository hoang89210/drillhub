# DrillHub — kế hoạch tổng (bản pivot quan trắc)

> Bản nháp 27/11/2026, cập nhật 17:15 ICT (Asia/Bangkok): bỏ hẳn module khoan, build mới theo quan trắc. **Chưa giao việc.**
> Hiện trạng đóng băng: [`docs/NHAT_KY.md`](docs/NHAT_KY.md).
> Merge vào `main` và mọi thay đổi production vẫn cần anh Hoàng duyệt.

Đội: Hoàng (lead, duyệt merge) · Thọ (dev) · Nga (QA) · Sa (ops: Supabase, Vercel, env).

---

## 1. Vì sao phải sửa plan

Pilot không phải nhà thầu khoan, mà là **Công ty CP Thế Giới Kỹ Thuật Miền Bắc**, nhà thầu quan trắc địa kỹ thuật.

Tài liệu họ gửi (Excel làm việc + *Báo cáo quan trắc tổng hợp tháng 7/2026*, 74 trang) cho thấy công việc hàng ngày là:

- Đo theo **chu kỳ** (thường 3 ngày/lần, một số hạng mục thưa hơn).
- So từng số với **chu kỳ gốc (CK1/CK0)** và với **chu kỳ trước**.
- Đối chiếu **ngưỡng 3 cấp** (cảnh báo 1, cảnh báo 2, hành động / dừng thi công).
- Xuất **báo cáo chu kỳ** và **báo cáo tháng** gửi tư vấn giám sát, nhà thầu thi công và chủ đầu tư.
- Làm thủ công trên Excel, rồi chép sang bản PDF/Word 70–80 trang. Có dấu hiệu lỗi chép và lỗi định dạng.

Phase 0–1 hiện tại (máy khoan, hố khoan, ca khoan, IoT rig, geofence, báo cáo ngày khoan) **không khớp** việc này. Schema `rig` / `borehole` / `drill_session` không chứa được điểm đo inclinometer, mốc toàn đạc, giếng nước, vết nứt, kingpost, hệ văng chống.

**Định vị lại:** DrillHub trước hết là phần mềm **báo cáo và giám sát quan trắc địa kỹ thuật** cho nhà thầu quan trắc Việt Nam, khớp mẫu báo cáo và tiêu chuẩn TCVN/AASHTO/ASTM họ đang dùng. Tham khảo giao diện MissionOS (Maxwell), nhưng hẹp hơn: đúng việc của TGKT Miền Bắc trước, chưa làm 3D/AGS4. **Quyết định 27/11 17:10 (anh Hoàng):** khách không làm khoan, nên **bỏ hẳn module khoan** (metric, dữ liệu, màn hình máy khoan/hố khoan/IoT rig/geofence). Build lại hoàn toàn theo mô hình quan trắc. Chỉ giữ hạ tầng dùng chung: Next.js/Vercel, Supabase, đăng nhập/phân quyền, giới hạn đăng nhập, cơ chế email/cron, khung import Excel.

Giá trị bán được ngay: giảm giờ công làm báo cáo, hết lỗi chép số, cảnh báo vượt ngưỡng trong ngày đo, một nơi để Coteccons / Core Asia / CĐT xem tiến độ ổn định hố đào.

---

## 2. Khách và dự án mẫu

| Hạng mục | Nội dung (lấy từ bìa báo cáo tháng 7 và file Excel) |
|---|---|
| Khách pilot | CP Thế Giới Kỹ Thuật Miền Bắc (nhà thầu quan trắc) |
| Dự án | Khu chức năng đô thị tại số 233, 233B và 235 đường Nguyễn Trãi, P. Khương Đình, Hà Nội |
| Chủ đầu tư | CP Đầu tư và Phát triển BĐS Minh An |
| TVQLDA và TVGS | Công ty TNHH Quản lý dự án Core Asia |
| Nhà thầu thi công | CP Xây dựng Coteccons |
| Chuẩn đã nêu trong báo cáo | TCVN 9360:2024, 9398:2012, 9399:2012, 9364:2024, 10304:2025, 9381:2012; AASHTO T254-80; ASTM D 5092; NĐ 15/2021, 06/2021, 175/2024; Luật Xây dựng 62/2020 |
| Thời gian số liệu trong Excel | 20/04/2026 → 26/11/2026 |

File Excel gốc và PDF báo cáo **không commit lên Git**. Chỉ mô tả cấu trúc trong plan này. Khi triển khai, import từ bản khách gửi (máy lead / kho riêng).

---

## 3. File Excel là nguồn MVP

File anh gửi có **12 sheet** (anh nhớ 11; sheet thứ 12 là `7.1 BIỂU ĐỒ MNN`, dữ liệu vẽ biểu đồ mực nước). Đây chính là sổ làm việc và cũng là bộ số liệu thô để dựng lại báo cáo. MVP phải **nhập được đúng workbook này**, không bắt khách đổi mẫu ở vòng đầu.

### 3.1 Các sheet

| # | Sheet | Hạng mục | Điểm đo | Chu kỳ trong file | Ngưỡng trong file | Ghi chú |
|---|---|---|---|---|---|---|
| 1 | `1. CHUYỂN VỊ ĐỈNH TƯỜNG VÂY` | Chuyển vị đỉnh tường vây (toàn đạc X/Y/Z) | NT-1…NT-20 và các mốc phụ NT-1A…; 4 mốc gốc D1, D10, D5, G8 | CK1 20/04/2026 → CK72 06/11/2026 (72 kỳ; một kỳ 1 bị tách 20/04 và 21/04) | **40 / 66 / 133,5 mm** | 61 dòng ghi «Vướng đường công vụ» (thường ở NT-1). Có cột vector hợp `√(Δx²+Δy²)`. |
| 2 | `2. CHUYỂN DỊCH NGANG -INC` | Inclinometer tường vây, hướng A/B, theo độ sâu | INC-01…INC-09, gắn tấm (ví dụ INC-01 = DW4P-4-13) | CK1 22/04/2026 → CK78 26/11/2026 | **70 / 100 / 140 mm** | Lấy chuyển vị lớn nhất so với CK1 và so với kỳ trước, kèm độ sâu cực trị. Cuối file CK77–78 gần như chỉ còn INC-01, có vẻ nhập dở. |
| 3 | `3. CHUYỂN DỊCH MÓNG CẨU THÁP` | Chuyển vị móng cẩu tháp X/Y/Z | CT1-1…CT1-4, CT2, CT3, CT4 (4 cẩu, mỗi cẩu 4 mốc; CT4 vào sau) | CK1 04/05/2026 → CK65 18/11/2026 | Cảnh báo **3 cm**, dừng **5 cm** | Cùng form với đỉnh tường vây. |
| 4 | `4. NGHIÊNG THÂN CẨU THÁP` | Nghiêng thân cẩu (cặp điểm trên/dưới, phương X/Y) | CT1-1/CT1-2, CT2, CT3, CT4 | CK1 10/05/2026 → CK25 18/11/2026 | **1%H** nếu H < 30 m; **1,5%H** nếu H > 30 m | Công thức `ɛi = fi / (Hi − Ho)`; so với kỳ đầu `Δɛi = ɛi − ɛo`. |
| 5 | `5. LÚN NỀN ĐƯỜNG` | Lún / trồi nền đường | M1…M18; mốc chuẩn MC1, MC2, MC3 (cao độ quốc gia) | CK1 10/05/2026 → CK28 15/11/2026 | **1 / 1,5 / 2 cm** | «−» là lún, «+» là trồi. Có tốc độ lún mm/tháng, độ lún lệch, kết luận. Báo cáo tháng 7 còn nêu ngưỡng lún công trình chính 5 / 8 / 10 cm — **không có trong sheet này**. Tên mốc trong PDF tháng 7 là D9; Excel dùng M1–M18 — cần hỏi khách. |
| 6 | `6. VẾT NỨT` | Vết nứt đỉnh tường vây | VN1…VN4 (có tọa độ) | CK1 09/05/2026 → CK19 20/09/2026 | **Không thấy** | Đo chiều dài L (mm) và độ rộng A (mm), Δ so với CK1 và kỳ trước. |
| 7 | `7.MỰC NƯỚC NGẦM` | Giếng quan trắc nước ngầm | NN1, NN2, NN3 | 25 kỳ, 18/05/2026 → 15/11/2026 | **Không thấy** | Cote công trình 7,5 = 0,00. Cột: cao độ đỉnh ống, mực nước từ đỉnh ống, cao độ mực nước theo cote. Đỉnh ống gần như cố định (NN1 −0,321; NN2 −1,115; NN3 −0,425). |
| 7.1 | `7.1 BIỂU ĐỒ MNN` | Dữ liệu vẽ biểu đồ mực nước | NN1…NN3 | Một phần các mốc thời gian (có ngày 16/08…14/10 và một cụm 04–25/07) | — | Sheet phụ, không phải nguồn độc lập. Nên sinh biểu đồ từ sheet 7, không nhập trùng. |
| 8 | `8.NGHIÊNG KINGPOST` | Nghiêng kingpost | **167** vị trí (K-1…K-184, một số số bị khuyết, ví dụ K-15, K-114) | **Chỉ CK1, 09/07/2026** | Cảnh báo **1/150**, hành động **1/100** (tỷ lệ; tiêu đề cột ghi «Cm» là nhầm) | Sheet lớn (~2.700 dòng). Mỗi điểm 4 hàng (2 phương × 2 điểm đo). Tên sheet ghi «KINGPOSST». |
| 9 | `9.VẾT NỨT DẦM SÀN B1` | Vết nứt dầm sàn tầng B1 | B1-VNS1…B1-VNS25 | 5 kỳ, 05/08/2026 → 30/09/2026 | **Không thấy** | Vị trí theo lưới trục (ví dụ X40–Y26). Đo dài, rộng, cao độ. PP: «Thước đo ngoại quan». |
| 10 | `10.VẾT NỨT DẦM SÀN B2` | Vết nứt dầm sàn tầng B2 | B2-VNS1…B2-VNS8 | Chỉ CK1 05/08/2026, **thiếu số đo** | **Không thấy** | Form giống B1, mới mở, chưa có dài/rộng. |
| 11 | `11. Hệ Văng chống` | Chuyển vị hệ văng chống | SR-1…SR-8, SK-1…SK-11 | CK1 10/09/2026 → CK13 30/09/2026 | **Không thấy** | Cùng form ΔX/ΔY/ΔZ, nhưng tọa độ ~1050–1070 / 560–590, **lệch hệ VN-2000** của các sheet tường vây. Nhiều khả năng là lưới địa phương của tầng hầm. |

Ba hạng mục **không có trong mục lục báo cáo tháng 7**: nghiêng kingpost, vết nứt dầm sàn B1/B2, hệ văng chống. Excel mới hơn và đầy hơn bản PDF tháng 7.

### 3.2 Vấn đề chất lượng dữ liệu (sản phẩm phải xử lý)

- **Lỗi kiểu ngày trong Excel:** ở sheet inclinometer, một số ô độ sâu / chuyển vị bị Excel hiểu thành ngày (`2026-03-02`, `2026-11-06`, `2026-06-11`). Đây là lỗi rất điển hình khi nhập số thập phân. Parser phải phát hiện và báo, không im lặng chuyển thành timestamp.
- **Ngưỡng đỉnh tường vây lệch nhau:** Excel 40 / 66 / 133,5 mm; báo cáo tháng 7 ghi 70 / 100 / 140 mm (7 / 10 / 14 cm). Cần hỏi khách ngưỡng nào đang có hiệu lực, và ngưỡng có thay đổi theo giai đoạn đào không.
- **Kỳ đo không đều, điểm mất số:** NT-1 «Vướng đường công vụ» 61 lần; CT4 và một số INC vào sau; CK77–78 của INC nhập chưa đủ 9 ống.
- **Đơn vị lẫn lộn:** mm, cm, m, %H, tỷ lệ 1/150. Header đôi khi sai (kingpost ghi «Cm»).
- **Hai hệ tọa độ:** tường vây / cẩu dùng VN-2000 (X ~ 2,32 triệu, Y ~ 584.000); hệ văng chống dùng lưới khác.
- **Header nhiều hàng, ô gộp, dòng «Chu kỳ N - ngày» xen kẽ dữ liệu** — không import được bằng ánh xạ cột phẳng. Cần profile riêng cho từng sheet.
- **Lỗi chép sang PDF:** báo cáo tháng 7 có số dạng `05.05`, `01.01`, `03.03`. Đây đúng là pain point sản phẩm giải được: tính Δ và xuất báo cáo từ một nguồn, không chép tay.

### 3.3 Kết luận tháng 7 (để làm test đối chiếu)

Trang 41 của báo cáo:

- INC-01: chuyển vị lớn nhất **−94,29 mm** tại độ sâu −0,5 m, **vượt cảnh báo 1 (70 mm)**; đã tăng tần suất đo.
- NT-5: chuyển vị **82,0 mm**, cũng vượt cảnh báo 1 (70 mm).
- Lún nền đường lớn nhất tại mốc được ghi là D9: **−8,78 mm** (còn trong ngưỡng 10 mm nếu lấy cảnh báo 1 = 1 cm).

MVP đạt khi hệ thống nạp workbook, tính lại các số này, và xuất bản báo cáo tháng 7 **trùng kết luận** (sau khi chốt ngưỡng đỉnh tường).

---

## 4. Người dùng và luồng việc

| Người dùng | Việc họ làm hôm nay | Việc sản phẩm phải làm |
|---|---|---|
| Kỹ thuật viên / đội đo TGKTMB | Đo hiện trường, gõ vào Excel, vẽ biểu đồ, viết nhận xét | Nhập file Excel hiện tại (hoặc nhập chu kỳ mới trên web). Hệ thống tính Δ, so ngưỡng, vẽ biểu đồ. |
| Phụ trách báo cáo / chỉ huy quan trắc | Làm báo cáo chu kỳ và báo cáo tháng, gửi TVGS / Coteccons / CĐT | Bấm xuất PDF/Word đúng khung mục lục I–V, có chỗ ký «Nhà thầu thi công / TVGS / Nhà thầu quan trắc». |
| TVGS (Core Asia), nhà thầu thi công (Coteccons), CĐT | Đọc PDF, khó xem xu hướng | (Có thể ở bước sau) cổng xem: mặt bằng màu theo ngưỡng, chuỗi thời gian, cảnh báo. MVP có thể bắt đầu bằng bản xem nội bộ + file xuất. |
| Ban chỉ huy công trường | Quyết định tăng tần suất hoặc dừng khi vượt ngưỡng | Cảnh báo gửi trong ngày đo, kèm điểm, độ lớn, cấp ngưỡng, khuyến nghị (tăng tần suất / dừng). |

---

## 5. Mô hình dữ liệu đề xuất (module quan trắc)

Schema mới `monitor`. Schema `drill` cũ sẽ được gỡ (bảng nghiệp vụ khoan + dữ liệu demo) sau khi anh Hoàng duyệt đúng phạm vi xoá; bảng tài khoản/phiên/giới hạn đăng nhập chuyển sang schema mới hoặc giữ lại. Không đụng `amc_*`.

- `project`, `stakeholder`, `standard_ref` — thông tin bìa báo cáo.
- `instrument_type` — inclinometer, prism (đỉnh tường), settlement, piezometer, crack_gauge, crane_base, crane_tilt, kingpost_tilt, strut, …
- `instrument` — mã (INC-01, NT-5, M9, VN1, NN2, K-12, SR-3, B1-VNS14…), vị trí / tấm / trục, tọa độ + hệ tọa độ, ngày lắp, cao độ đỉnh ống, trạng thái (đang đo / mất / vướng).
- `control_point` — mốc chuẩn MC1–MC3, D1, D10…
- `threshold_set` — 3 cấp theo hạng mục hoặc từng điểm, có hiệu lực theo khoảng thời gian (để xử lý việc đổi ngưỡng).
- `survey_cycle` — số kỳ, ngày giờ, người đo, ghi chú, tần suất (bình thường / tăng cường).
- `reading` — giá trị thô. Inclinometer: một kỳ = một profile theo độ sâu × hướng. Nghiêng: cặp điểm, phương, f, H. Vết nứt: L, A, cao độ.
- `derived` (tính lại khi nhập, không sửa tay): Δ so với kỳ gốc, Δ so với kỳ trước, vector hợp, ɛ, tốc độ, cực trị và độ sâu cực trị.
- `alert_event` — mở khi vượt cấp, có workflow ack / tăng tần suất / resolved.
- `site_note` — «Vướng đường công vụ», «không tiếp cận», «mất mốc».
- `import_batch` — file gốc, người nhập, sheet, số dòng ok/lỗi.
- `report_export` — báo cáo chu kỳ / tháng, file xuất, người ký.

Luật mặc định (lấy từ file, chỉnh được): như bảng mục 3.1. Hạng mục chưa có ngưỡng thì vẫn lưu số và vẽ biểu đồ, không tự cảnh báo cho đến khi khách chốt số.

---

## 6. Các phase

| Phase | Trọng tâm | Trạng thái | Tag |
|---|---|---|---|
| 0–1 (cũ) | Module khoan: Excel khoan, IoT rig, bản đồ, geofence | **Bỏ** theo quyết định 27/11 17:10. Code giữ trong lịch sử Git (tag `phase-0` … `phase-1.1`) để tham khảo, gỡ khỏi `main`. | — |
| 1.5 (cũ) | Admin nguồn dữ liệu cho module khoan | **Bỏ.** Đóng PR #3; chỉ lấy lại ý tưởng/khung upload + lịch sử import khi làm Phase 2. | — |
| **M0** | Dọn nền: gỡ module khoan khỏi code, gỡ schema/dữ liệu `drill` trên DB (sau khi duyệt), dựng khung schema `monitor` | Chờ chốt | `m0` |
| **M1** | **MVP quan trắc cho TGKT Miền Bắc**: nhập Excel 12 sheet → tính Δ → ngưỡng → dashboard → xuất báo cáo | Chờ chốt | `m1` |
| M2 | Nhập liệu hiện trường, ảnh vết nứt, offline, nhiều dự án của cùng khách | Chưa bắt đầu | `m2` |
| M3 | Cổng xem cho TVGS / CĐT / nhà thầu thi công; phân quyền theo dự án | Chưa bắt đầu | `m3` |
| M4 | Kết nối thiết bị tự ghi (inclinometer / IoT quan trắc) nếu khách có | Để sau | `m4` |

### M0 — Dọn nền (khoảng 1–2 ngày)

- Code: xoá trang/API/luật cảnh báo/simulator/báo cáo ngày của module khoan. Giữ đăng nhập, phân quyền, rate-limit, logout, health, khung email/cron, khung import.
- DB: gỡ bảng nghiệp vụ khoan và dữ liệu demo Metro Line 5 trong schema `drill` **chỉ khi anh Hoàng duyệt đúng phạm vi** (xem `docs/NHAT_KY.md`). Không đụng `amc_*`.
- Vercel: bỏ cron `iot-tick`; cron báo cáo đổi sang báo cáo quan trắc ở M1.
- Production: trong lúc dọn, trang chủ hiện "Đang chuyển sang DrillHub Quan trắc".

### M1 — MVP quan trắc (đề xuất 4 tuần sau M0)

Mục tiêu: lấy đúng workbook của dự án Nguyễn Trãi, dựng lại được báo cáo tháng 7 và một báo cáo chu kỳ gần nhất, chạy song song 1–2 chu kỳ thật.

**Tuần 1 — Nền tảng + import**
- Hoàn thiện schema `monitor`, migration, RLS, role app. Không đụng `amc_*`.
- Parser 12 sheet: nhận diện dòng «Chu kỳ N – ngày», điểm đo, đơn vị, ô ngày bị lỗi, dòng ghi chú.
- Lưu file gốc theo batch; báo lỗi theo sheet / dòng / ô.
- Seed dự án Nguyễn Trãi từ workbook (bản khách gửi, không commit file gốc).
- Test: số kỳ, số điểm, một mẫu Δ của NT-5, INC-01, M1, NN1 trùng Excel (sau khi xử lý ô lỗi).

**Tuần 2 — Dashboard, biểu đồ, cảnh báo**
- Mặt bằng điểm đo (tô màu theo cấp ngưỡng; điểm vướng / mất hiện rõ).
- Bảng theo hạng mục, lọc chu kỳ, xem Δ so với gốc và so với kỳ trước.
- Biểu đồ: profile inclinometer theo độ sâu (nhiều kỳ chồng lên nhau), chuỗi thời gian đỉnh tường / lún / nước ngầm, vector chuyển vị đỉnh tường, nghiêng cẩu và kingpost.
- Cảnh báo 3 cấp, email dry-run rồi gửi thử cho anh Hoàng. Luật «tăng tần suất đo» khi vượt cảnh báo 1 (đúng việc đã làm ở tháng 7).

**Tuần 3 — Xuất báo cáo đúng mẫu**
- Báo cáo chu kỳ (bảng + biểu đồ + ngưỡng + ghi chú mất điểm).
- Báo cáo tháng đúng khung mục lục I–V của bản tháng 7: cơ sở pháp lý và tiêu chuẩn, kết quả từng hạng mục, kết luận và kiến nghị, phụ lục bình sai / biểu đồ / ảnh / mặt bằng (ảnh và bình sai: đính kèm nếu có, chưa OCR tự động ở MVP).
- Khối chữ ký 3 bên. Xuất PDF (Word nếu khách bắt buộc).
- Đối chiếu dòng với bản tháng 7 họ đã phát hành.

**Tuần 4 — Chạy song song**
- Khách (hoặc anh Hoàng thay mặt) nhập 1–2 chu kỳ mới bằng đúng file Excel họ đang dùng.
- Đo giờ công làm báo cáo so với cách cũ; đếm lỗi parser; chỉnh mapping.
- Tiêu chí xong: xuất được báo cáo tháng/chu kỳ mà phụ trách quan trắc nhận là dùng được, không phải đánh lại bảng.

### M2 trở đi — chỉ phác, chưa ước lượng

Nhập trực tiếp trên web/điện thoại tại hiện trường (kể cả mất sóng), chụp ảnh vết nứt, nhiều công trình song song, cổng xem cho TVGS/CĐT, rồi mới tính thiết bị tự ghi.

---

## 7. Việc cố ý không làm trong M0–M1

- Không merge PR #3, không apply 0005, không phát triển gì thêm cho module khoan.
- Không force-push để xoá hash mật khẩu cũ, trừ khi anh Hoàng quyết.
- Không commit file Excel/PDF của khách lên Git.
- Không bật email thật cho người ngoài, chưa có domain Resend.
- Không tự bịa ngưỡng cho nước ngầm, vết nứt, dầm sàn, hệ văng chống.
- Không làm 3D, AGS4, AI tóm tắt ở vòng này.
- Không xây kết nối IoT quan trắc cho đến khi biết khách có thiết bị tự ghi.

---

## 8. Câu hỏi cần chốt khi brainstorm

1. Ngưỡng đỉnh tường vây đang áp dụng là 40 / 66 / 133,5 mm (Excel) hay 70 / 100 / 140 mm (báo cáo tháng 7)? Có đổi theo giai đoạn đào không?
2. Nước ngầm, vết nứt tường, vết nứt dầm sàn, hệ văng chống: ngưỡng bao nhiêu? Ai ban hành (TVTK)?
3. Mốc lún trong PDF là D9, trong Excel là M1–M18 — đây là đổi tên hay hai bộ mốc khác nhau?
4. Đội đo nhập tay vào workbook này, hay xuất từ phần mềm máy toàn đạc / thủy chuẩn / đầu đo inclinometer? Có file thô nào khác không?
5. Báo cáo chu kỳ gửi ai, Word hay PDF, ai ký? Báo cáo tháng có bắt buộc đúng 74 trang / đúng phụ lục bình sai không?
6. Kingpost mới có 1 kỳ (09/07), B2 mới mở chưa có số — MVP tuần 1–3 có cần xuất hai hạng mục này không, hay chỉ lưu và để trống trong báo cáo?
7. Hệ văng chống dùng lưới tọa độ nào? Có file quy đổi sang VN-2000 không?
8. Khách đang quan trắc bao nhiêu công trình song song? Có muốn xem nhiều dự án trong Phase 2 không, hay chỉ Nguyễn Trãi?
9. Tên sản phẩm có giữ "DrillHub" không, khi không còn làm khoan?

---

## 9. Cách làm việc sau khi chốt

1. Anh Hoàng duyệt hoặc sửa `plan.md` này (nhánh `docs/plan-quan-trac-tgktmb`).
2. Lead cập nhật file, merge khi được duyệt, rồi mới giao việc cho Thọ / Sa / Nga theo M0 rồi từng tuần M1.
3. Mỗi hết phase vẫn đẩy Git một lần, gắn tag, cập nhật bảng ở mục 6.
4. Routine báo cáo giờ chỉ bật lại khi team trở lại code.
