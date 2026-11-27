import ExcelJS from "exceljs";

/** Minimal copies of the remaining 8 source sheets, with INVENTED numbers only. */
export function syntheticOtherSheets(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();

  const inc = wb.addWorksheet("2. CHUYỂN DỊCH NGANG -INC");
  inc.getCell("B6").value = "Cảnh báo lần 1 (mm)"; inc.getCell("C6").value = "Cảnh báo lần 2 (mm)"; inc.getCell("D6").value = "Giá trị hành động (mm)";
  inc.getCell("B7").value = 11; inc.getCell("C7").value = 22; inc.getCell("D7").value = 33;
  inc.getCell("A20").value = "Chu kỳ 1"; inc.getCell("B20").value = "01/01/2026";
  inc.getCell("A21").value = "SYN-INC-1"; inc.getCell("B21").value = "PLATE-1"; inc.getCell("C21").value = "Chu kỳ 1";
  inc.getCell("D21").value = 1.5; inc.getCell("E21").value = -0.5; inc.getCell("F21").value = 0.7; inc.getCell("G21").value = -1;
  inc.getCell("A22").value = "Chu kỳ 2"; inc.getCell("B22").value = "31/01/2026";
  inc.getCell("A23").value = "SYN-INC-1"; inc.getCell("C23").value = "Chu kỳ 2";
  inc.getCell("D23").value = new Date(2026, 9, 2); // Excel mis-parsed number -> date
  inc.getCell("E23").value = -1; inc.getCell("F23").value = 1.2; inc.getCell("G23").value = -2;

  const crane = wb.addWorksheet("4. NGHIÊNG THÂN CẨU THÁP");
  crane.getCell("B6").value = "Cảnh báo H<30m";
  crane.getCell("C6").value = "Cảnh báo H>30m";
  crane.getCell("B7").value = "1%H";
  crane.getCell("C7").value = "1,5%H";
  crane.getCell("A20").value = "Chu kỳ 1- 01/01/2026";
  crane.getCell("A21").value = "CT1-1"; crane.getCell("B21").value = 1; crane.getCell("C21").value = 1000; crane.getCell("G21").value = 5; crane.getCell("M21").value = "Y";
  crane.getCell("A22").value = "CT1-1"; crane.getCell("B22").value = 2; crane.getCell("C22").value = 1010; crane.getCell("G22").value = 25; crane.getCell("M22").value = "Y";
  crane.getCell("A23").value = "Chu kỳ 2 - 31/01/2026";
  crane.getCell("A24").value = "CT1-1"; crane.getCell("B24").value = 1; crane.getCell("C24").value = 1002; crane.getCell("G24").value = 5; crane.getCell("M24").value = "Y";
  crane.getCell("A25").value = "CT1-1"; crane.getCell("B25").value = 2; crane.getCell("C25").value = 1015; crane.getCell("G25").value = 25; crane.getCell("M25").value = "Y";

  const settlement = wb.addWorksheet("5. LÚN NỀN ĐƯỜNG");
  settlement.getCell("B6").value = "Cảnh báo lần 1 (cm)"; settlement.getCell("B7").value = 1;
  settlement.getCell("C7").value = 1.5; settlement.getCell("D7").value = 2;
  settlement.getCell("B11").value = "MC1"; settlement.getCell("C11").value = 10;
  settlement.getCell("A24").value = "Chu kỳ 1"; settlement.getCell("B24").value = new Date(2026, 0, 1);
  settlement.getCell("A25").value = "M1"; settlement.getCell("B25").value = 10;
  settlement.getCell("A26").value = "M2"; settlement.getCell("B26").value = 20;
  settlement.getCell("A27").value = "Chu kỳ 2"; settlement.getCell("B27").value = new Date(2026, 0, 31);
  settlement.getCell("A28").value = "M1"; settlement.getCell("B28").value = 9.99;
  settlement.getCell("A29").value = "M2"; settlement.getCell("B29").value = 19.985;

  const crack = wb.addWorksheet("6. VẾT NỨT");
  crack.getCell("A8").value = 1; crack.getCell("B8").value = 100; crack.getCell("C8").value = 200;
  crack.getCell("A9").value = 2; crack.getCell("B9").value = 110; crack.getCell("C9").value = 210;
  crack.getCell("A22").value = "Chu kỳ 1:  01/01/2026";
  crack.getCell("A23").value = 1; crack.getCell("B23").value = "VN1"; crack.getCell("C23").value = 10; crack.getCell("D23").value = 0.5;
  crack.getCell("A24").value = "Chu kỳ 2:  31/01/2026";
  crack.getCell("A25").value = 1; crack.getCell("B25").value = "VN1"; crack.getCell("C25").value = 12; crack.getCell("D25").value = 0.5;
  crack.getCell("E25").value = { formula: "C25-C23", result: 2 };

  const water = wb.addWorksheet("7.MỰC NƯỚC NGẦM");
  water.getCell("A25").value = 1; water.getCell("B25").value = "01/01/2026"; water.getCell("D25").value = "NN1";
  water.getCell("E25").value = { formula: "50-5", result: 45 }; water.getCell("G25").value = 1.25;
  water.getCell("I25").value = { formula: "E25-G25", result: 43.75 };
  water.getCell("A26").value = 1; water.getCell("B26").value = "01/01/2026"; water.getCell("D26").value = "NN2";
  water.getCell("E26").value = { formula: "60-5", result: 55 }; water.getCell("G26").value = 2;

  wb.addWorksheet("7.1 BIỂU ĐỒ MNN").getCell("A1").value = "chart only";

  const kingpost = wb.addWorksheet("8.NGHIÊNG KINGPOST");
  kingpost.getCell("B18").value = "Cảnh báo (Cm)"; kingpost.getCell("D18").value = "Giá trị dừng thi công";
  kingpost.getCell("B19").value = "1/150"; kingpost.getCell("D19").value = "1/100";
  kingpost.getCell("A31").value = "CHU KỲ 1 01/01/2026";
  kingpost.getCell("A32").value = 1; kingpost.getCell("B32").value = "K-1"; kingpost.getCell("C32").value = "X"; kingpost.getCell("D32").value = 1;
  kingpost.getCell("E32").value = 1000; kingpost.getCell("G32").value = 100;
  kingpost.getCell("A33").value = 1; kingpost.getCell("B33").value = "K-1"; kingpost.getCell("C33").value = "X"; kingpost.getCell("D33").value = 1.1;
  kingpost.getCell("E33").value = 1010; kingpost.getCell("G33").value = 2000;

  const slab = wb.addWorksheet("9.VẾT NỨT DẦM SÀN B1");
  slab.getCell("A38").value = "CHU KỲ 01"; slab.getCell("H38").value = new Date(2026, 7, 5);
  slab.getCell("A41").value = 1; slab.getCell("B41").value = "B1-VNS1"; slab.getCell("C41").value = "X1-Y1";
  slab.getCell("D41").value = "01"; slab.getCell("E41").value = 100; slab.getCell("F41").value = 0.1;
  slab.getCell("G41").value = 5; slab.getCell("H41").value = "Thước đo ngoại quan";

  return wb;
}
