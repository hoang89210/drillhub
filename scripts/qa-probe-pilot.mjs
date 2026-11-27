import ExcelJS from "exceljs";

const path = process.argv[2];
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path);

const wall = wb.worksheets[0];
console.log("--- NT-5 large vectors (mm) ---");
let n = 0;
for (let r = 1; r <= wall.rowCount && n < 12; r++) {
  if (String(wall.getCell(r, 1).value ?? "") !== "NT-5") continue;
  const m = wall.getCell(r, 13).value;
  const res = m && typeof m === "object" && "result" in m ? m.result : m;
  if (typeof res === "number" && Math.abs(res) > 0.05) {
    console.log(`r${r} vectorM=${res} mm=${(res * 1000).toFixed(3)}`);
    n++;
  }
}

console.log("--- INC-01 |A| > 90 ---");
const inc = wb.worksheets[1];
for (let r = 1; r <= inc.rowCount; r++) {
  if (String(inc.getCell(r, 1).value ?? "") !== "INC-01") continue;
  const d = inc.getCell(r, 4).value;
  if (typeof d === "number" && Math.abs(d) > 90) {
    let h = "";
    for (let u = r - 1; u >= Math.max(1, r - 8); u--) {
      const t = String(inc.getCell(u, 1).value ?? "");
      if (/Chu/i.test(t)) {
        h = `${t} / ${String(inc.getCell(u, 2).value)}`;
        break;
      }
    }
    console.log(`r${r} A=${d} depth=${inc.getCell(r, 5).value} hdr=${h}`);
  }
}

console.log("--- M9 min base settlement mm ---");
const s = wb.worksheets[4];
let min = 0;
let minr = 0;
for (let r = 1; r <= s.rowCount; r++) {
  if (String(s.getCell(r, 1).value ?? "") !== "M9") continue;
  const d = s.getCell(r, 4).value;
  const res = d && typeof d === "object" && "result" in d ? d.result : d;
  if (typeof res === "number" && res < min) {
    min = res;
    minr = r;
  }
}
console.log(`min=${min} row=${minr}`);

// count date cells on INC
let dateCells = 0;
for (let r = 1; r <= inc.rowCount; r++) {
  if (!/^INC-/i.test(String(inc.getCell(r, 1).value ?? ""))) continue;
  for (const c of [4, 6, 8, 10]) {
    const v = inc.getCell(r, c).value;
    if (v instanceof Date) dateCells++;
  }
}
console.log(`INC date-corrupted number cells (cols D/F/H/J): ${dateCells}`);
