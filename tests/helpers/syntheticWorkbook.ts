import ExcelJS from "exceljs";

/** Build a workbook shaped like the client's position sheets, with INVENTED numbers only. */
export function syntheticPositionWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const wall = wb.addWorksheet("1. CHUYỂN VỊ ĐỈNH TƯỜNG VÂY");
  wall.getCell("A5").value = "TÊN MỐC";
  wall.getCell("A7").value = "D1"; wall.getCell("B7").value = 1000; wall.getCell("C7").value = 2000; wall.getCell("D7").value = 10;
  wall.getCell("B12").value = "Cảnh báo lần 1 (mm)";
  wall.getCell("C12").value = "Cảnh báo lần 2 (mm)";
  wall.getCell("D12").value = "Giá trị hành động (mm)";
  wall.getCell("B13").value = 10; wall.getCell("C13").value = 20; wall.getCell("D13").value = 30;

  wall.getCell("A19").value = "Chu kỳ 1 -  01/01/2026";
  wall.getCell("A20").value = "SYN-N1"; wall.getCell("B20").value = 100; wall.getCell("C20").value = 200; wall.getCell("D20").value = 5; wall.getCell("K20").value = "Số đọc ban đầu";
  wall.getCell("A21").value = "SYN-N2"; wall.getCell("B21").value = 110; wall.getCell("C21").value = 210; wall.getCell("D21").value = 6; wall.getCell("K21").value = "Số đọc ban đầu";
  wall.getCell("A22").value = "Chu kỳ 2 -  31/01/2026";
  wall.getCell("A23").value = "SYN-N1"; wall.getCell("B23").value = 100.012; wall.getCell("C23").value = 199.995; wall.getCell("D23").value = 5.004;
  wall.getCell("E23").value = { formula: "B23-$B$20", result: 0.012 };
  wall.getCell("F23").value = { formula: "C23-$C$20", result: -0.005 };
  wall.getCell("M23").value = { formula: "SQRT(E23^2+F23^2)", result: 0.013 };
  wall.getCell("A24").value = "SYN-N2"; wall.getCell("K24").value = "Vướng đường công vụ";
  wall.getCell("A25").value = "Chu kỳ 3 -  02/03/2026";
  wall.getCell("A26").value = "SYN-N1"; wall.getCell("B26").value = 100.012; wall.getCell("C26").value = 199.995; wall.getCell("D26").value = 5.004;

  const crane = wb.addWorksheet("3. CHUYỂN DỊCH MÓNG CẨU THÁP");
  crane.getCell("B12").value = "Cảnh báo (Cm)";
  crane.getCell("C12").value = "Giá trị dừng thi công (Cm)";
  crane.getCell("D12").value = "Giá trị dừng thi công (Cm)";
  crane.getCell("B13").value = 3; crane.getCell("C13").value = 5; crane.getCell("D13").value = 5;
  crane.getCell("A19").value = "Chu kỳ 1 -  04/05/2026";
  crane.getCell("A20").value = "SYN-CT1-1"; crane.getCell("B20").value = 300; crane.getCell("C20").value = 400; crane.getCell("D20").value = 4;

  const strut = wb.addWorksheet("11. Hệ Văng chống");
  strut.getCell("A19").value = "Chu kỳ 1 -  10/09/2026";
  strut.getCell("A20").value = "SYN-SR-1"; strut.getCell("B20").value = 1000; strut.getCell("C20").value = 500; strut.getCell("D20").value = -12;
  return wb;
}
