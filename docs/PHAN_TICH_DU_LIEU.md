# Phân tích dữ liệu khách (TGKT Miền Bắc) và thiết kế lại data model

> Cập nhật 27/11/2026 (ICT). Người viết: lead. Nguồn: đọc **cả công thức lẫn giá trị** của workbook 12 sheet khách gửi
> (openpyxl, `data_only` và công thức) và phụ lục V.1 của báo cáo tháng 7/2026.
> **Không có số liệu khách trong file này**, chỉ mô tả cấu trúc, tên cột và công thức. File gốc của khách không nằm trong Git.
> File này bổ sung cho [`PLAN_TONG_THE.md`](PLAN_TONG_THE.md) (mục 3 lấy data model từ đây). Nếu hai file lệch nhau thì file này thắng về dữ liệu.

## 0. Kết luận ngắn

1. **12 sheet là 12 bảng báo cáo** (mẫu biểu gửi TVGS/CĐT), không phải dữ liệu thô. Mỗi sheet trộn bốn thứ: số đo nhập tay, cột tính bằng công thức, tham số cố định (ngưỡng, mốc khống chế) và ghi chú. Vì vậy **không map 1 sheet = 1 bảng**. Importer chỉ lấy cột số đo gốc + tham số, **bỏ qua cột tính** (tính lại bằng code, rồi đối chiếu với số cached trong Excel).
2. Số đo gốc có thật trong file ở: nghiêng cẩu, nghiêng kingpost, mực nước ngầm, vết nứt (tường, dầm sàn). Ở các hạng mục còn lại chỉ có **kết quả đã xử lý**: tọa độ X/Y/Z toàn đạc (đỉnh tường, móng cẩu, văng chống), cao độ sau bình sai (lún nền đường), và **chỉ số tóm tắt lớn nhất** (inclinometer; không có profile theo độ sâu, không có số đọc A+/A−). Số thô của các hạng mục đó nằm ngoài file: phần mềm bình sai thủy chuẩn (HHMAPS 2019, có trong phụ lục báo cáo), file máy toàn đạc, file đầu đo inclinometer. Đây là câu hỏi số 1 cho khách.
3. **"Chu kỳ gốc" không phải CK1 của sheet.** Mỗi điểm đo lấy lần đo đầu tiên **của chính nó** làm gốc (điểm thêm sau như NT-16, NT-19, CT4, SR/SK có gốc muộn hơn). Số chu kỳ trong sheet inclinometer là số chu kỳ **riêng từng ống**, khác số chu kỳ chung của đợt đo. Có cả trường hợp đặt lại gốc (chuỗi cộng dồn ở NT-20).
4. **Công thức Δ trong Excel dựa vào vị trí dòng** (trừ dòng cách nhau N hàng) nên hỏng khi bộ điểm của đợt đo đổi: tìm thấy ≥ 220 công thức trỏ nhầm điểm ở sheet 1. Đây là lý do để tính bằng code theo mã điểm, và là giá trị bán hàng cụ thể ("số trong báo cáo có thể đang sai").
5. Không có công thức nào so với ngưỡng. Cấp cảnh báo hiện được đánh giá bằng mắt, kết luận ghi tay. Ngưỡng nằm ở ô tĩnh đầu sheet (một số sheet không có).
6. Data model mới chia 4 lớp: **danh mục → phiên đo + số đo thô (bảng riêng theo kiểu đo) → giá trị tính (code, lưu cache, tính lại khi sửa số thô) → cảnh báo/báo cáo (đầu ra)**. Bảng `reading` dạng chung trong migration 0006 (PR #5) nên thay bằng 5 bảng số đo theo kiểu (mục 7 và 9).

---

## 1. Bảng phân loại 12 sheet

Ký hiệu: **R** = số đo gốc nhập tay; **T** = cột tính (công thức); **P** = tham số cố định; **G** = ghi chú.

| # | Sheet | Báo cáo gì | Số đo gốc (R) | Cột tính (T) | Tham số (P) | Số công thức |
|---|---|---|---|---|---|---|
| 1 | CHUYỂN VỊ ĐỈNH TƯỜNG VÂY | Bảng chuyển vị đỉnh tường theo từng chu kỳ (toàn đạc) | X, Y, Z từng điểm NT-x mỗi chu kỳ (**tọa độ đã xử lý**, không phải góc/cạnh thô) | Δx Δy ΔZ so với gốc và so với kỳ trước; vector `√(Δx²+Δy²)`; hiệu vector hai kỳ liền nhau (cột trợ không tiêu đề) | Tọa độ 4 mốc khống chế D1, D10, D5, G8; ngưỡng 3 cấp "Tất cả" | 11.635 |
| 2 | CHUYỂN DỊCH NGANG -INC | Bảng tóm tắt chuyển vị ngang lớn nhất của 9 ống inclinometer | **Không có số đo gốc.** Chỉ có kết quả: chuyển vị lớn nhất hướng A/B so với kỳ 1 và so với kỳ trước, kèm độ sâu cực trị | Không có công thức (dán giá trị từ phần mềm đầu đo) | Ngưỡng 3 cấp; tên tấm ống (vị trí tấm) | 0 |
| 3 | CHUYỂN DỊCH MÓNG CẨU THÁP | Chuyển vị móng 4 cẩu, mỗi cẩu 4 mốc | X, Y, Z từng mốc | Δ như sheet 1 (không có vector) | Tọa độ 4 mốc khống chế; ngưỡng cảnh báo / dừng (đơn vị cm) | 5.044 |
| 4 | NGHIÊNG THÂN CẨU THÁP | Độ nghiêng thân 4 cẩu, 2 phương X/Y | Khoảng cách ngang tới 2 điểm (trên/dưới) bằng mm; độ cao hai điểm (m) | f = hiệu hai khoảng cách; ε = f / ΔH; Δε = ε − ε gốc; giới hạn = ΔH × 1% | Ngưỡng 1%H (H<30 m) / 1,5%H (H>30 m); phương X hoặc Y | 652 |
| 5 | LÚN NỀN ĐƯỜNG | Lún/trồi 18 mốc nền đường theo mốc độ cao quốc gia | Cao độ H từng mốc M1–M18 mỗi chu kỳ (**cao độ sau bình sai**, không phải số đọc mia) | ΔH so với kỳ trước và so với gốc (mm); trung bình, min, max của chu kỳ; độ lún lệch; tốc độ mm/tháng | Cao độ quốc gia mốc MC1–MC3; ngưỡng 3 cấp (cm); quy ước dấu "−" lún, "+" trồi | 1.161 |
| 6 | VẾT NỨT | Vết nứt đỉnh tường vây (4 vết) | Chiều dài L, độ rộng A (mm), đo tay | Δ so với gốc và so với kỳ trước, cho L và A | Tọa độ X, Y của vết nứt | 288 |
| 7 | MỰC NƯỚC NGẦM | Mực nước 3 giếng quan trắc | Mực nước từ đỉnh ống (m), đo tay mỗi lần | Cao độ đỉnh ống theo cote công trình; cao độ mực nước = cao độ đỉnh ống − mực nước từ đỉnh ống | Cao độ đỉnh ống (nằm **cứng trong công thức**), cote công trình 7,5 = 0,00 | 148 |
| 7.1 | BIỂU ĐỒ MNN | **Dữ liệu vẽ 4 biểu đồ** mực nước | Không. Giá trị dán từ sheet 7 (đã đối chiếu: trùng) | Không | Không | 0 |
| 8 | NGHIÊNG KINGPOST | Độ nghiêng 168 kingpost, 2 phương X/Y, 4 chu kỳ | Khoảng cách ngang (mm) và độ cao mốc (mm) của 2 điểm trên/dưới, mỗi phương | f; ε = \|f / ΔH\| (có giá trị tuyệt đối, mất dấu); Δε so với CK1 | Cảnh báo 1/150, hành động 1/100 | 6.384 |
| 9 | VẾT NỨT DẦM SÀN B1 | Sổ theo dõi 25 vết nứt dầm sàn tầng B1, 5 chu kỳ | Chiều dài, chiều rộng (mm), cao độ vết nứt (m), phương pháp kiểm tra | Không có công thức (không tính Δ) | Vị trí theo lưới trục | 0 |
| 10 | VẾT NỨT DẦM SÀN B2 | Như sheet 9, 8 vết, mới có khung | Chưa có số đo | Không | Vị trí lưới trục | 0 |
| 11 | Hệ Văng chống | Chuyển vị 19 điểm hệ văng chống (SR-1..8, SK-1..11), 13 chu kỳ | X, Y, Z từng điểm (lưới tọa độ cục bộ tầng hầm, **không phải VN-2000**) | Δ như sheet 1 | Không có ngưỡng | 1.368 |

Mỗi sheet còn có 2 ảnh dán (logo/mặt bằng bố trí mốc) và khối chữ ký; không có dữ liệu. Sheet 7.1 có 4 biểu đồ Excel trỏ vào chính nó.

### Số thô còn thiếu (không có trong file)

| Hạng mục | Có gì | Thiếu gì | Khả năng nằm ở đâu (cần khách xác nhận) |
|---|---|---|---|
| Đỉnh tường, móng cẩu, văng chống | X, Y, Z cuối cùng | Góc ngang/đứng, khoảng cách, trạm đo, tọa độ trạm máy | Máy toàn đạc (file xuất) hoặc phần mềm bình sai lưới |
| Inclinometer | Chuyển vị lớn nhất từng hướng + độ sâu | Số đọc A+/A−/B+/B− (hoặc A0/A180) theo độ sâu, hằng số đầu đo, số đọc gốc | File đầu đo / phần mềm inclinometer |
| Lún nền đường | Cao độ sau bình sai | Chênh cao đo từng đoạn, số trạm, sai số khép | HHMAPS 2019 (phụ lục V.1: bảng trị đo/SHC/trị bình sai + kiểm tra ổn định mốc + sai số khép) |
| Nghiêng, nước, nứt, kingpost | Đủ số đo | — | — |

---

## 2. Chi tiết từng sheet

### Sheet 1 — Chuyển vị đỉnh tường vây (toàn đạc)

- **Cấu trúc:** đầu sheet 4 mốc khống chế (tên + X/Y/Z) và bảng ngưỡng 3 cấp. Sau đó là khối **"Chu kỳ N – ngày"** lặp 72 lần; mỗi khối là các dòng điểm đo (chỉ điểm **có đo** kỳ đó: từ 5 đến 26 điểm/khối). CK1 bị tách làm hai ngày (hai khối cùng số 1).
- **Số đo gốc (R):** cột B/C/D = X/Y/Z (m).
- **Cột tính (T):**
  - E, F, G = Δx, Δy, ΔZ **so với lần đo đầu của điểm** (`=B{r} − $B${dòng gốc của điểm}`).
  - H, I, J = Δ so với kỳ trước (`=B{r} − B{r−N}`, N = số dòng của khối, tức **trỏ theo vị trí dòng**).
  - M = `SQRT(E²+F²)` vector hợp (m). N = lặp tên điểm (cột trợ). O = M − M(kỳ trước). P = O của kỳ trước. Các cột M–P **không có tiêu đề**.
- **P (cố định):** tọa độ 4 mốc khống chế; ngưỡng 3 cấp ở ô tĩnh.
- **G (ghi chú):** cột K, hai giá trị: "Số đọc ban đầu" (dòng gốc) và "Vướng đường công vụ" (61 dòng; điểm đó **không có số liệu**, các ô số để trống).
- **Phát hiện:**
  - Gốc của mỗi điểm là lần đo đầu của riêng nó: 28 điểm, lần đo đầu rơi vào 11 chu kỳ khác nhau (điểm thêm dần, kể cả các điểm phụ có hậu tố A như NT-1A).
  - Công thức trỏ nhầm: khoảng 175 công thức Δ-so-gốc trỏ sang dòng của điểm khác, khoảng 47 công thức Δ-so-kỳ-trước trỏ nhầm, khoảng 60 công thức trỏ gốc không phải lần đo đầu (có thể là chủ ý: NT-20 dùng chuỗi cộng dồn `=$E$801+(B−B kỳ trước)`, trông như nối lại sau khi đổi gốc; cần khách xác nhận).
  - Có chu kỳ lặp y hệt số của chu kỳ trước (nghi chép lại), có tọa độ Y của một điểm phụ lệch hẳn cỡ cả cây số so với điểm kế bên (nghi gõ nhầm chữ số). Hai loại này importer phải cảnh báo.
  - Số trong báo cáo (NT-5 ≈ 82,0 mm) khớp vector của NT-5 ở CK48 31/07/2026 trong Excel **trong khoảng 0,2 mm**, không khớp chính xác (làm tròn hoặc số liệu khác). Test đối chiếu dùng dung sai 0,5 mm.

### Sheet 2 — Chuyển dịch ngang INC (tóm tắt)

- **Bảng gì:** mỗi khối "Chu kỳ N – ngày" liệt kê INC-01…09 với vị trí tấm ống, **số chu kỳ của chính ống** (cột C) và 8 con số: chuyển vị lớn nhất hướng A và B so với kỳ 1 (+ độ sâu), và so với kỳ trước (+ độ sâu). Ba cột ngưỡng L/M/N lặp lại cho mỗi dòng.
- **Số đo gốc:** **không có**. Không có profile theo độ sâu, không có số đọc A+/A−. Mọi số đều là kết quả từ phần mềm đầu đo, dán vào.
- **Phát hiện:**
  - Hầu hết số được lưu **dạng chuỗi** ("92.58"), và **114 ô bị Excel chuyển thành ngày** (số thập phân gõ vào bị hiểu là ngày/tháng). Không phục hồi chắc chắn được vì không biết dạng gõ gốc (ngày và tháng có thể bị đảo). Importer đánh dấu `invalid` + giữ `raw_text`, người dùng nhập lại.
  - Số chu kỳ của sheet (1…78) khác số chu kỳ của ống: INC-01 ở đợt đo chung thứ 48 là chu kỳ riêng thứ 30 (INC-01, INC-02 bắt đầu đo muộn hơn INC-03…05). Cần cột `instrument_cycle_no` hoặc tính bằng thứ tự đo của ống.
  - Cuối sheet, chu kỳ 77 và 78 chỉ có INC-01 và dòng 78 **trùng y hệt** dòng 77.
  - Số trong báo cáo (INC-01, −94,29 mm tại −0,5 m) khớp một ô trong sheet: INC-01, CK chung 48 (31/07/2026), hướng A. **Dấu âm trong báo cáo, dương trong Excel**: cần quy ước dấu và hướng A/B so với tường (câu hỏi cho khách).
- **Kết luận cho model:** M1 chỉ nhập được **bảng tóm tắt**. Lưu là giá trị tham chiếu (`reference_value`, mục 6) và dựng biểu đồ cực trị theo thời gian. Profile theo độ sâu (`meas_incl`) là bảng có sẵn nhưng để trống cho đến khi khách đưa file đầu đo.

### Sheet 3 — Chuyển dịch móng cẩu tháp
Giống sheet 1 nhưng sạch hơn: 16 mốc (CT1-1…CT4-4), 65 chu kỳ, không có vector, **không có công thức trỏ nhầm**. Ngưỡng ghi đơn vị "(Cm)" nhưng Δ tính bằng m: parser phải quy đổi và ghi rõ đơn vị.

### Sheet 4 — Nghiêng thân cẩu
- **Cấu trúc:** mỗi chu kỳ (25 chu kỳ) lặp một header; mỗi cẩu/phương là một cặp 2 dòng: điểm 1 (dưới) và điểm 2 (trên).
- **R:** C = khoảng cách ngang tới điểm đo (mm, đọc từ máy), G = độ cao mốc (m), M = phương X hoặc Y (tham số của cặp).
- **T:** E = f = C(điểm 2) − C(điểm 1) (mm); I = ε = E / ((G2 − G1) × 1000); J = Δε = I − I(chu kỳ đầu của cặp); L = (G2 − G1) × 1% (m).
- **P:** ngưỡng 1%H nếu H < 30 m, 1,5%H nếu H > 30 m (H = hiệu hai độ cao).
- **Cần hỏi:** ngưỡng áp lên đại lượng nào: f, ε, hay Δε. Ô L chỉ là 1%·ΔH (m), không có phép so sánh.

### Sheet 5 — Lún nền đường
- **R:** cột B (cao độ H mốc, m) theo từng chu kỳ; 18 mốc M1–M18 cố định; 28 chu kỳ. Cao độ này đã là **kết quả bình sai**.
- **T:** C = (H − H kỳ trước) × 1000 (mm). D = (H − H kỳ 1) × 1000. Tổng hợp theo chu kỳ (đặt ở dòng đầu khối): E = AVERAGE(C), F = AVERAGE(D), G = MAX(IF(C<0,C)) (**lún nhỏ nhất** theo biên độ, tức số âm gần 0 nhất), H = MIN(C), I = MAX(IF(D<0,D)), J = MIN(D), K = |I − J| / 120000 (**độ lún lệch**, hằng số 120.000 viết cứng, chưa rõ nghĩa), L = E / (số ngày giữa 2 chu kỳ / 30), M = F / (số ngày từ kỳ đầu / 30), đều mm/tháng. Cột N "Kết luận" trống.
- **P:** cao độ quốc gia MC1–MC3; ngưỡng 1 / 1,5 / 2 cm (không có công thức dùng ngưỡng, kết luận ghi tay ở C8:C10); chú thích "−" lún, "+" trồi.
- **Lưu ý:** trong phụ lục V.1 của báo cáo (HHMAPS 2019), lưới thủy chuẩn đặt tên điểm **D1…D18** còn Excel dùng **M1…M18**; cao độ cùng bậc, nhiều khả năng là một bộ mốc đổi tên (báo cáo tháng 7 gọi điểm lún lớn nhất là D9). Câu hỏi 3 của plan vẫn cần khách xác nhận.
- **Khác:** mốc MC1–MC3 cũng được bình sai lại mỗi chu kỳ (phụ lục có bảng "phân tích độ ổn định mốc cơ sở", tiêu chuẩn Smax ≤ 0,90 mm). Phần này không có trong Excel, cần cho báo cáo (xem `control_point_value`, M2).

### Sheet 6 — Vết nứt đỉnh tường vây
R: L, A (mm), 4 vết, 19 chu kỳ. T: Δ so với CK1 và so với kỳ trước cho cả L, A. P: tọa độ X, Y vết nứt. Không có ngưỡng. Nhiều chu kỳ có số **giống hệt** chu kỳ trước (có thể không đổi, có thể chép lại): đưa vào cảnh báo "số lặp".

### Sheet 7 — Mực nước ngầm
R: G = mực nước từ đỉnh ống (m). P: cao độ đỉnh ống, **viết cứng trong công thức** `=<cao độ đỉnh ống>-7.5` (số thứ nhất là cao độ đỉnh ống theo mốc quốc gia, 7,5 là cote công trình = 0,00): model phải lấy hai số đó ra thành thuộc tính của giếng (`pipe_top_elevation_m`, `site_datum_offset_m`). T: I = E − G. 25 chu kỳ × 3 giếng, một ô thiếu (NN1 ở chu kỳ 3). Không có ngưỡng.

### Sheet 7.1 — Biểu đồ MNN
Chỉ giá trị dán từ cột I của sheet 7 + 4 biểu đồ Excel. **Không nhập.** Biểu đồ phải sinh từ dữ liệu sheet 7. Importer chỉ dùng sheet này để kiểm tra chéo.

### Sheet 8 — Nghiêng kingpost
R: E = khoảng cách ngang (mm), G = độ cao mốc (**mm**, trong khi sheet 4 là m); mỗi kingpost có hai phương X/Y, mỗi phương hai điểm (D = 1/1.1 và 2/2.2). 168 vị trí × 4 chu kỳ (09/07, 24/08, 06/09, 12/09/2026). T: F = f, H = ABS(f / (G1 − G2)), I = H − H(CK1). J/K = 1/150, 1/100. Δε chỉ so với CK1, không so với kỳ trước. **Dấu của độ nghiêng bị mất** do ABS: cần hỏi có cần phân biệt hướng nghiêng không.

### Sheet 9, 10 — Vết nứt dầm sàn B1, B2
Sổ theo dõi thuần: tên vết, vị trí lưới trục, chu kỳ ("01".."05" dạng chuỗi), chiều dài, chiều rộng, cao độ vết nứt, phương pháp ("Thước đo ngoại quan"), ghi chú. Không có công thức, không có ngưỡng. Ngày chu kỳ nằm ở một ô ngày phía trên khối. Sheet 10 mới có khung 8 vết, chưa có số.

### Sheet 11 — Hệ văng chống
Giống sheet 1 (X/Y/Z, Δ gốc và Δ kỳ trước), 19 điểm, 13 chu kỳ, **lưới tọa độ cục bộ** (khác VN-2000), cao độ Z âm. Công thức sạch. Header sheet ghi nhầm "ĐỈNH TƯỜNG VÂY". Không có ngưỡng.

---

## 3. Công thức chuẩn để code (tính bằng TypeScript)

Mọi công thức dưới đây đọc từ file; không thêm công thức ngoài file trừ khi ghi "cần khách xác nhận". Đơn vị chuẩn khi lưu: tọa độ/cao độ **m**, khoảng cách ngang và f **mm**, Δ hiển thị **mm** (kèm đơn vị ngưỡng của từng hạng mục).

| Đại lượng | Công thức | Áp dụng |
|---|---|---|
| Δ gốc (từng trục) | `v(n) − v(gốc của điểm)` | prism, crane_base, strut (x, y, z); settlement (z); crack (L, A) |
| Δ kỳ trước | `v(n) − v(kỳ đo liền trước của chính điểm đó)` (**theo mã điểm, không theo vị trí dòng**) | như trên |
| Vector hợp | `√(Δx² + Δy²)` theo Δ gốc | prism (và có thể crane_base, strut) |
| Lún | `ΔH × 1000` (mm), dấu "−" lún, "+" trồi | settlement |
| Tổng hợp chu kỳ | trung bình, min/max của Δ kỳ trước và Δ gốc; "lún nhỏ nhất" = số âm gần 0 nhất | settlement |
| Tốc độ lún | `trung bình Δ / (số ngày / 30)` mm/tháng, cho kỳ trước và từ đầu | settlement |
| Độ lún lệch | `\|min tổng − max tổng\| / 120000` (hằng số **chưa rõ nghĩa**) | settlement, cần Q |
| f | `d(điểm trên) − d(điểm dưới)` (mm) | crane_tilt, kingpost_tilt |
| ε | `f / ((H trên − H dưới) × 1000)` (crane, H tính m); `\|f / (H trên − H dưới)\|` (kingpost, H tính mm) | tilt |
| Δε | `ε(n) − ε(kỳ đầu của cặp/phương)` | tilt |
| Giới hạn nghiêng | `(H trên − H dưới) × 1%` hoặc `× 1,5%` tùy H < 30 m | crane_tilt |
| Cao độ mực nước | `cao độ đỉnh ống (theo cote) − mực nước từ đỉnh ống`, với cao độ đỉnh ống theo cote = `cao độ đỉnh ống quốc gia − 7,5` | piezometer |
| INC: cực trị | `max \|chuyển vị\|` theo độ sâu, từng hướng, so với kỳ 1 và kỳ trước, kèm độ sâu | inclinometer. **Công thức từ số đọc thô cần phần mềm/hằng số đầu đo của khách** |

Quy tắc chung:
- Điểm có trạng thái `obstructed`/`not_measured`/`invalid` **không tham gia tính** và không sinh cảnh báo; Δ kỳ trước lấy kỳ **có số liệu** gần nhất (không phải kỳ liền trước theo lịch) và ghi rõ kỳ nào.
- Baseline mỗi điểm: mặc định lần đo hợp lệ đầu tiên; cho phép **đặt lại gốc** có lý do (bảng `instrument_baseline`).
- Mỗi giá trị tính lưu `algo_version` và hai chu kỳ tham chiếu (gốc, trước) để kiểm toán.
- Kết quả tính được so với số cached trong Excel (cột công thức): lệch quá dung sai (đề xuất 0,5 mm, 1e-6 với tỷ số) thì ghi cảnh báo "Excel khác tính lại" kèm ô nguồn. Đây là cách phát hiện công thức Excel trỏ nhầm.

---

## 4. Data model mới, 4 lớp

Mọi bảng nằm trong schema `monitor`. Cột "Nguồn nhập": **Form** = nhập tay trên web, **Excel** = import workbook TGKT, **Máy** = file máy đo (sau này), **Hệ thống** = sinh bởi code.

### Lớp 1 — Danh mục (ít thay đổi)

| Bảng | Cột chính | Nguồn nhập | Ghi chú |
|---|---|---|---|
| `project` | code, name, client_name (nhà thầu quan trắc), owner_name (CĐT), location, crs mặc định, timezone, is_demo, meta jsonb (số hợp đồng…) | Form | Có trong 0006 |
| `project_party` (**mới**) | project_id, role (`owner`, `pm_supervision`, `contractor`, `monitoring`, `designer`), name, rep_name, rep_title, sign_order, is_signer | Form | Bìa báo cáo và khối chữ ký 3 bên |
| `standard_ref` (**mới**, M1) | code, title, applies_to | Form (seed) | Mục I.2 của báo cáo |
| `instrument_type` | code, name_vi, measure_kind (`position`, `incl_profile`, `tilt_pair`, `water_depth`, `crack`), default_unit, sort_order | Hệ thống (seed) | Có trong 0006; thêm `measure_kind`; thêm type `slab_crack` |
| `instrument` | project_id, type_code, code, group_code (ví dụ cẩu CT1, kingpost K-12), location_desc (tấm ống, lưới trục), x/y/z + crs, installed_on, pipe_top_elevation_m, site_datum_offset_m, height_m, status (`active`, `obstructed`, `lost`, `damaged`, `retired`), meta | Form, Excel | Có trong 0006; thêm group_code, site_datum_offset_m, height_m |
| `control_point` | project_id, code, kind, x/y/z, crs, elevation_datum, status | Form, Excel | Mốc khống chế: D1, D10, D5, G8, MC1–MC3 |
| `threshold_set` | project_id, type_code hoặc instrument_id, quantity, unit, basis, comparison, level1/2/3, valid_from/valid_to, **condition jsonb** (ví dụ `{"h_lt_m":30}`), source, note | Form | Có trong 0006; thêm `condition` để biểu diễn 1%H / 1,5%H |
| `instrument_baseline` (**mới**) | instrument_id, quantity_group, baseline_cycle_id, valid_from, reason, created_by | Hệ thống, Form | Gốc theo từng điểm, cho phép đặt lại |
| `equipment` (**mới**, M1 tùy chọn) | project_id, kind (`total_station`, `level`, `inclinometer_probe`), name, serial, calibrated_until | Form | Báo cáo thường nêu máy và hiệu chuẩn |

### Lớp 2 — Phiên đo và số đo thô (nhập mỗi chu kỳ)

| Bảng | Cột chính | Nguồn nhập |
|---|---|---|
| `survey_cycle` | project_id, type_code, cycle_no, label ("CK12"), surveyed_at, surveyor, equipment_id, frequency (`normal`/`increased`), note, import_batch_id | Form, Excel |
| `meas_position` | cycle_id, instrument_id, x_m, y_m, z_m (null được: lún chỉ có z), status, raw_text, source_ref | Excel; Form; Máy (toàn đạc, thủy chuẩn) |
| `meas_incl` | cycle_id, instrument_id, depth_m, a_plus, a_minus, b_plus, b_minus (hoặc a0/a180, **cần khách xác nhận**), status | Máy (file đầu đo); Form hạn chế |
| `meas_tilt` | cycle_id, instrument_id, direction (`X`/`Y`), d_upper_mm, d_lower_mm, h_upper_m, h_lower_m, status | Excel, Form |
| `meas_water` | cycle_id, instrument_id, depth_from_top_m, status | Excel, Form |
| `meas_crack` | cycle_id, instrument_id, length_mm, width_mm, elevation_m, method, status | Excel, Form |
| `import_batch` | project_id, filename, sha256, content bytea, sheets jsonb, rows_total/ok/error, errors jsonb, status | Hệ thống |
| `site_note` | project_id, instrument_id, cycle_id, kind (`obstructed`, `no_access`, `lost`, `damaged`, `other`), text | Excel ("Vướng đường công vụ"), Form |
| `reference_value` (**mới**) | project_id, cycle_id, instrument_id, quantity, depth_m, direction, value, unit, source_ref | Excel (cột tính, bảng tóm tắt INC) |
| (M2) `control_point_value` | cycle_id, control_point_id, z_adjusted_m, deviation_mm, stable | Máy (HHMAPS), Form |
| (M2) `leveling_obs` | cycle_id, from_point, to_point, dh_m, stations, adjusted_dh_m | Máy (HHMAPS) |

Quy ước chung cho `meas_*`: mỗi dòng gắn **một phiên** (`cycle_id`) và **một điểm**; `status` thuộc `ok`, `not_measured`, `obstructed`, `invalid`; `status <> 'ok'` thì số đo có thể null và giữ `raw_text` (ô lỗi ngày của Excel). Khóa tự nhiên: (cycle_id, instrument_id[, direction][, depth_m]).

### Lớp 3 — Giá trị tính (không nhập tay)

| Bảng | Cột chính | Nguồn |
|---|---|---|
| `derived` | cycle_id, instrument_id, quantity (`dx_base`, `dx_prev`, `vector_xy`, `eps`, `d_eps`, `rate_mm_month`…), depth_m, direction, value, unit, baseline_cycle_id, previous_cycle_id, algo_version, computed_at | Hệ thống |
| `derived_cycle` (**mới**) | cycle_id, quantity (`mean_prev`, `mean_base`, `min`, `max`, `diff_settlement`, `rate_avg`…), value, unit, algo_version | Hệ thống |

**Tính bằng code (TypeScript) rồi lưu vào `derived` như cache, tính lại khi có thay đổi.** Lý do:
- Công thức có luật nghiệp vụ (bỏ điểm vướng, lấy kỳ có số liệu gần nhất, đặt lại gốc, cực trị theo độ sâu, tốc độ theo ngày) khó viết, khó test trong SQL view; viết hàm thuần dễ kiểm thử bằng golden-file với Excel.
- Dashboard, cảnh báo và báo cáo đọc nhanh từ bảng cache; so sánh được với số Excel (`reference_value`).
- Khi sửa số thô hoặc đổi gốc: trong **cùng transaction** xóa và tính lại `derived` của (điểm, từ chu kỳ bị sửa trở đi) và `derived_cycle` của chu kỳ ảnh hưởng, rồi chạy lại đánh giá cảnh báo. Có nút "Tính lại toàn dự án" cho admin.
- Cache không bao giờ sửa tay; mỗi dòng ghi `algo_version`. Nếu sau này cần realtime thật thì chuyển phần Δ đơn giản sang view SQL, giữ code cho phần phức tạp.

### Lớp 4 — Cảnh báo và báo cáo (đầu ra)

| Bảng | Cột chính | Nguồn |
|---|---|---|
| `alert_event` | project_id, instrument_id, cycle_id, threshold_set_id, level 1–3, quantity, value, threshold_value, unit, status (`open`/`ack`/`resolved`), action, dedupe_key, ack_by, resolved_by | Hệ thống (khi tính xong), người xử lý bấm ack/resolve |
| `report_export` | project_id, kind (`cycle`/`monthly`), period_from/to, format, status (`draft`/`issued`/`superseded`), signers jsonb, content bytea (**chỉ khi `issued`**), params | Hệ thống |
| `notification_log` (**mới**) | alert_id, channel, to, status (`dry_run`/`sent`/`failed`), sent_at | Hệ thống |
| `audit_log` (**mới**) | actor, action, table, row_key, before jsonb, after jsonb, at | Hệ thống |

Nguyên tắc "đầu ra": cảnh báo chỉ lưu **trạng thái xử lý** và ảnh chụp giá trị/ngưỡng tại thời điểm mở (vì ngưỡng có thể đổi sau đó), không lưu lặp số liệu. Báo cáo **bản nháp không lưu** (sinh lại từ dữ liệu); chỉ báo cáo đã phát hành (`issued`) lưu file, bất biến.

---

## 5. Vì sao bảng số đo theo kiểu đo, không dùng một bảng `reading` chung

| | Một bảng `reading` dạng chung (khóa-giá trị) | Bảng riêng theo kiểu đo (chọn) |
|---|---|---|
| Nghiêng (cặp điểm trên/dưới, mỗi điểm có 2 số: khoảng cách và độ cao) | Phải ghép nhiều dòng bằng `sub_point` + `quantity`, dễ thiếu một nửa cặp mà DB không chặn | Một dòng `meas_tilt` có đủ 4 số, `NOT NULL` kiểm tra đủ |
| Inclinometer (nhiều độ sâu × A+/A−/B+/B−) | Mỗi độ sâu thành 4 dòng, hàng chục nghìn dòng | Một dòng/độ sâu với 4 cột |
| Kiểm tra giá trị | Một cột `value` không thể có CHECK riêng từng loại | CHECK theo loại (độ rộng ≥ 0, độ sâu ≤ 0…) |
| Truy vấn Δ và biểu đồ | Phải pivot | Truy vấn trực tiếp theo cột |
| Form nhập tay | Một form chung rất khó dùng | Mỗi bảng một form |
| Thêm kiểu đo mới | Không cần migration | Cần thêm bảng (chấp nhận được: kiểu đo hiếm khi thêm) |

Đổi lại: có 5 bảng thay vì 1. `reading` rỗng nên bỏ đi không mất gì.

---

## 6. Luồng nhập liệu và hồ sơ import theo sheet

Importer đọc workbook bằng exceljs, **mỗi sheet một hồ sơ (profile)**, không có ánh xạ cột phẳng. Mọi hồ sơ: lấy tên điểm theo mã, kỳ theo dòng "Chu kỳ N – ngày", bỏ qua cột công thức nhưng **đọc giá trị cached** (`cell.result`) để so với số tính lại; báo lỗi theo sheet/dòng/ô; lưu file gốc theo batch (sha256).

| Sheet | Đọc vào (bảng) | Đọc để đối chiếu | Bỏ qua |
|---|---|---|---|
| 1, 3, 11 | `meas_position` (x, y, z); mốc khống chế → `control_point`; ngưỡng → `threshold_set`; "Vướng…" → `site_note` + `obstructed` | Δ, vector | Cột M–P, ảnh |
| 2 | `instrument` (tên, tấm ống), số cực trị → `reference_value`; số chu kỳ ống | — | Cột ngưỡng lặp L/M/N (lấy một lần vào `threshold_set`) |
| 4 | `meas_tilt` | f, ε, Δε | Giới hạn L |
| 5 | `meas_position` (z); cao độ quốc gia → `control_point` | ΔH, tổng hợp chu kỳ, tốc độ | Cột kết luận trống |
| 6 | `meas_crack` (L, A) | Δ | — |
| 7 | `meas_water`; cao độ đỉnh ống + 7,5 lấy từ công thức → thuộc tính `instrument` | Cao độ mực nước | — |
| 7.1 | không | kiểm tra chéo | toàn bộ |
| 8 | `meas_tilt` (kingpost, đổi mm sang m khi lưu `h_*`) | f, ε, Δε | J/K (hằng số 1/150, 1/100 lấy vào `threshold_set`) |
| 9, 10 | `meas_crack` (+ elevation, method, vị trí lưới trục vào `instrument.location_desc`) | — | — |

Kiểm tra bắt buộc khi import (hiện trong màn hình xem trước): ô ngày/chuỗi ở cột số; số lặp y hệt kỳ trước; tọa độ nhảy bất thường so với kỳ trước và so với điểm kề; điểm chưa có trong danh mục; chu kỳ lệch ngày; công thức Excel khác tính lại.

Nguồn nhập từng loại về sau: toàn đạc và thủy chuẩn đi từ **file máy/phần mềm bình sai** vào `meas_position`; inclinometer từ file đầu đo vào `meas_incl`; nghiêng, nước, nứt nhập **form trên điện thoại** (M2).

---

## 7. Đối chiếu với migration 0006 (PR #5)

Nếu 0006 chưa áp lên production thì sửa thẳng 0006 trong PR #5 (gọn nhất); nếu đã áp thì viết `0007_monitor_measurements.sql`, thêm bảng và đổi cột (`reading` rỗng nên `drop` an toàn). Dù cách nào cũng **Sa backup trước** và chỉ chạy sau khi anh Hoàng duyệt.

### Đúng, giữ nguyên
`project`, `instrument_type` (seed 9 loại), `control_point`, `import_batch` (giới hạn 4 MB ≥ kích thước workbook hiện tại, cần theo dõi), `survey_cycle` (unique gồm `surveyed_at` nên chấp nhận chu kỳ trải hai ngày), `alert_event` (dedupe + workflow), `site_note`, `report_export`, RLS FORCE + policy `drill_app_all`, grants chỉ cho `drill_app`.

### Sai hoặc không khớp dữ liệu thật
| Chỗ | Vấn đề | Sửa |
|---|---|---|
| `reading` (khóa-giá trị) | Không biểu diễn tốt cặp nghiêng, profile inclinometer, cao độ cần cả điểm lẫn giá trị phụ | Thay bằng `meas_position`, `meas_incl`, `meas_tilt`, `meas_water`, `meas_crack` |
| `survey_cycle.is_baseline` | Gốc là **theo từng điểm**, không theo chu kỳ | Bỏ cột, thêm `instrument_baseline` |
| `survey_cycle` thiếu số chu kỳ riêng của điểm (INC) | INC đánh số theo ống | Tính từ thứ tự đo, hoặc thêm `instrument_cycle_no` ở bảng số đo |
| `threshold_set` | Không biểu diễn "1%H nếu H<30 m, 1,5%H nếu H>30 m"; đơn vị ngưỡng khác đơn vị số đo (cm so với mm) | Thêm `condition jsonb`; luôn lưu `unit` ngưỡng và quy đổi khi so sánh |
| `instrument_type.default_unit`/`quantities` | `crane_base`, `strut` ghi `mm` trong khi số đo gốc là m; `crane_tilt` và `kingpost_tilt` dùng cùng cặp `f`,`h` nhưng khác đơn vị độ cao (m so với mm) | Chuẩn hóa đơn vị lưu (m cho tọa độ/cao độ, mm cho khoảng cách ngang), ghi rõ trong `quantities` |
| `derived` | Không có giá trị cấp **chu kỳ** (trung bình, min, max, lún lệch, tốc độ) | Thêm `derived_cycle` |
| Hằng số trong công thức Excel | Cao độ đỉnh ống + 7,5, hằng 120000, ngưỡng viết cứng | Đưa vào thuộc tính (`instrument`, `threshold_set`), hằng 120000 để chờ khách giải thích |

### Thiếu
`project_party` (4 bên trên bìa + chữ ký), `standard_ref`, `equipment`, `instrument_baseline`, 5 bảng `meas_*`, `derived_cycle`, `reference_value`, `notification_log`, `audit_log`; cột `instrument.group_code`, `site_datum_offset_m`, `height_m`; M2: `control_point_value`, `leveling_obs`, `project_member`.

### Thừa hoặc nên cân nhắc
- `reading` (thay thế).
- `survey_cycle.frequency` giữ lại (phục vụ "tăng tần suất đo").
- `instrument.lat/lon`: dữ liệu khách chỉ có VN-2000 và lưới cục bộ; giữ nhưng **sinh bằng code** từ x/y khi cần vẽ bản đồ, không nhập tay.
- `import_batch.content bytea`: workbook hiện tại khoảng 3 MB sát giới hạn 4 MB; M2 chuyển sang Supabase Storage.
- `report_export.content bytea`: chỉ lưu bản `issued`.

---

## 8. Câu hỏi cho khách (cập nhật)

Nhóm A–C là 13 câu mới từ lần đọc công thức (số 1–13); nhóm D là các câu cũ của plan (§7.2 của `PLAN_TONG_THE.md`) còn mở.

**A. Số thô nằm ở đâu**
1. Tọa độ X/Y/Z đỉnh tường, móng cẩu, văng chống trong Excel: là kết quả bình sai hay số đo thô của máy? Số thô (góc, cạnh, trạm máy) nằm ở file máy toàn đạc hay sổ đo? Có file xuất nào không?
2. Inclinometer: số đọc theo độ sâu (A+/A−/B+/B−, hoặc A0/A180) nằm ở phần mềm hay file đầu đo nào? Tên máy/phần mềm, hằng số đầu đo, độ sâu bước đo (0,5 m?), cách tính chuyển vị tích lũy.
3. Lún nền đường: số trị đo chênh cao từng đoạn và số trạm có từ HHMAPS 2019 cho **mọi chu kỳ** hay chỉ chu kỳ nêu trong phụ lục? Có xuất file `.txt/.csv` từ HHMAPS không?
4. Quy ước dấu và hướng A/B của inclinometer so với tường vây (báo cáo ghi âm, Excel ghi dương).

**B. Công thức và ngưỡng**
5. Gốc của mỗi điểm là lần đo đầu của riêng điểm đó, đúng không? Khi nào được đặt lại gốc (ví dụ NT-20) và ai quyết định?
6. Độ lún lệch = `|min − max| / 120000`: 120.000 là gì (khoảng cách mốc tính bằng mm)? Công thức đúng là gì?
7. Nghiêng cẩu/kingpost: ngưỡng áp lên f, ε hay Δε? Kingpost dùng giá trị tuyệt đối (mất dấu): có cần biết hướng nghiêng?
8. Ngưỡng tường vây: Excel 40 / 66 / 133,5 mm hay báo cáo tháng 7 70 / 100 / 140 mm? (Câu 1 cũ, **chưa trả lời**.) Chú ý: kết luận báo cáo tháng 7 ("vượt cảnh báo 1 (70 mm)") khớp bộ 70/100/140.
9. Ngưỡng nước ngầm, vết nứt tường, vết nứt dầm sàn, hệ văng chống, và ngưỡng lún công trình chính (5 / 8 / 10 cm trong báo cáo) do ai ban hành (TVTK)? (Câu 2 cũ.)

**C. Chất lượng dữ liệu**
10. Các ô inclinometer bị Excel chuyển thành ngày: khách có bản gốc không, hay chấp nhận nhập lại từ phần mềm đầu đo?
11. Các chu kỳ có số giống hệt chu kỳ trước (đỉnh tường, vết nứt), và INC CK78 giống CK77: là số không đổi, đo chép lại hay nhập dở?
12. Một tọa độ Y của điểm phụ (NT-1A/2A) lệch hẳn cỡ cả cây số: gõ nhầm chữ số?
13. Báo cáo ghi NT-5 82,0 mm, Excel tính ra lệch 0,2 mm ở chu kỳ gần nhất: báo cáo lấy số từ chu kỳ/phiên bản nào, làm tròn thế nào?

**D. Câu cũ (plan §8) còn mở**
- Câu cũ 3: mốc lún D1–D18 (PDF) và M1–M18 (Excel) là một bộ đổi tên hay hai bộ mốc?
- Câu cũ 4: đội đo nhập tay vào workbook, hay xuất từ phần mềm? (gộp với câu 1–3).
- Câu cũ 5: báo cáo chu kỳ gửi ai, Word hay PDF, ai ký? Báo cáo tháng có bắt buộc đúng 74 trang và đúng phụ lục bình sai không?
- Câu cũ 6: kingpost (168 vị trí, 4 chu kỳ) và dầm sàn B1/B2 có đưa vào báo cáo tháng không? Mục lục báo cáo tháng 7 không có ba mục này.
- Câu cũ 7: hệ văng chống dùng lưới tọa độ cục bộ nào, có file quy đổi về VN-2000?
- Câu cũ 8: bao nhiêu công trình quan trắc song song?
- Câu cũ 9: tên sản phẩm, có giữ "DrillHub"?
