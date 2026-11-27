import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Pool } from "pg";
import ExcelJS from "exceljs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, "..");
const { loadWorkbook } = await import(pathToFileURL(path.join(root, "src/lib/ingest/workbook.ts")).href);
const { parseWorkbook } = await import(pathToFileURL(path.join(root, "src/lib/ingest/parseWorkbook.ts")).href);
const { buildImportPlan } = await import(pathToFileURL(path.join(root, "src/lib/monitor/importPlan.ts")).href);

const pilot = process.env.PILOT_XLSX_PATH!;
const bytes = new Uint8Array(await readFile(pilot));
const loaded = await loadWorkbook(path.basename(pilot), bytes);
if (!loaded.ok) throw new Error("unreadable");
const parsed = parseWorkbook(loaded.workbook);
const plan = buildImportPlan(parsed, {
  projectId: process.env.E2E_PROJECT_ID ?? "11111111-1111-4111-8111-111111111111",
  actor: "qa@local", filename: path.basename(pilot), sha256: "c".repeat(64),
  sizeBytes: bytes.byteLength,
  sheets: loaded.workbook.worksheets.map((w: { name: string; state: string; rowCount: number; columnCount: number }) => ({
    name: w.name, state: String(w.state), rowCount: w.rowCount, columnCount: w.columnCount,
  })),
});
console.log(`statements=${plan.statements.length}`);
const pool = new Pool({ connectionString: process.env.DATABASE_URL!, ssl: false });
const client = await pool.connect();
try {
  await client.query("begin");
  for (let i = 0; i < plan.statements.length; i++) {
    const s = plan.statements[i];
    try {
      await client.query(s.text, s.values);
    } catch (e) {
      console.log(`FAIL index=${i}`);
      console.log(s.text);
      console.log("VALUES", JSON.stringify(s.values).slice(0, 800));
      console.log("ERROR", (e as Error).message);
      await client.query("rollback");
      process.exit(1);
    }
  }
  await client.query("commit");
  console.log("ALL OK");
} finally {
  client.release();
  await pool.end();
}
