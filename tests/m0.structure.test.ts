import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MONITOR_TABLES } from "@/lib/monitor/schema";

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((f) => {
    const rel = path.join(dir, f);
    return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : [rel];
  });
const MIG = "supabase/migrations/0006_monitor_schema.sql";

describe("M0: drilling module removed", () => {
  it("vercel.json schedules no cron (iot-tick and daily-report removed)", () => {
    expect(JSON.parse(read("vercel.json")).crons).toEqual([]);
  });
  it("no source file references a dropped drill business table or drilling module", () => {
    const dropped = ["rig", "borehole", "drill_session", "soil_layer", "spt", "core_recovery", "iot_reading", "alert_rule", "alert_event", "daily_report", "report_recipient", "import_batch", "site", "project"];
    const bad: string[] = [];
    for (const f of walk("src").filter((f) => /\.(ts|tsx)$/.test(f))) {
      const s = readFileSync(path.join(root, f), "utf8");
      for (const t of dropped) if (new RegExp(`drill\\.${t}\\b`).test(s) || new RegExp(`t\\("${t}"\\)`).test(s)) bad.push(`${f}: ${t}`);
      if (/@\/lib\/(sim|alerts|report|rigs|metrics|mapdata)\b|ingest\/(excel|iot)\b/.test(s)) bad.push(`${f}: drilling import`);
    }
    expect(bad).toEqual([]);
  });
  it("drilling routes and pages are gone", () => {
    for (const p of ["src/app/(app)/rigs", "src/app/(app)/boreholes", "src/app/(app)/map", "src/app/api/iot", "src/app/api/ingest", "src/app/api/cron/iot-tick", "src/app/api/cron/daily-report", "src/lib/sim", "samples"]) {
      expect(existsSync(path.join(root, p)), p).toBe(false);
    }
  });
  it("no xlsx package, no customer files committed under tests/ or test-data/", () => {
    const pkg = JSON.parse(read("package.json"));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }.xlsx).toBeUndefined();
    const binaries = ["tests", "test-data"].filter((d) => existsSync(path.join(root, d))).flatMap(walk).filter((f) => /\.(xlsx|xls|pdf|docx)$/i.test(f));
    expect(binaries).toEqual([]);
  });
});

describe("migration 0006 (schema monitor)", () => {
  const sql = read(MIG).replace(/--.*$/gm, ""); // code only (the header comment explains drill / amc_*)
  it("creates exactly the tables the code expects", () => {
    const created = [...sql.matchAll(/create table if not exists monitor\.(\w+)/g)].map((m) => m[1]).sort();
    expect(created).toEqual([...MONITOR_TABLES].sort());
  });
  it("is idempotent-shaped, drill_app only, RLS forced, never touches drill / amc_*", () => {
    expect(sql).toMatch(/^begin;/m);
    expect(sql).toMatch(/^commit;/m);
    expect(sql).not.toMatch(/create table (?!if not exists)/i);
    expect(sql).not.toMatch(/create (unique )?index (?!if not exists)/i);
    expect(sql).toContain("grant usage on schema monitor to drill_app");
    expect(sql).toContain("force row level security");
    expect(sql).toContain("create policy drill_app_all on monitor.%I for all to drill_app");
    expect(sql).toContain("revoke all on all tables in schema monitor from %I");
    expect(sql).not.toMatch(/\bdrill\.\w+/);
    expect(sql).not.toMatch(/amc_/i);
    expect(sql).not.toMatch(/\bdrop table\b/i);
  });
});
