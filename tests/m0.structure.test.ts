import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((f) => {
    const rel = path.join(dir, f);
    return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : [rel];
  });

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

describe("M0: no monitor-specific code in this PR (schema draft lives on feat/monitor-schema-draft)", () => {
  it("no 0006 migration, no src/lib/monitor, no monitor flags in health/db", () => {
    expect(existsSync(path.join(root, "supabase/migrations/0006_monitor_schema.sql"))).toBe(false);
    expect(existsSync(path.join(root, "src/lib/monitor"))).toBe(false);
    expect(read("src/lib/data/dbcheck.ts")).not.toMatch(/monitor/i);
    expect(read("src/lib/http.ts")).not.toMatch(/MIGRATION_PENDING/);
  });
  it("migrations on disk are only 0001–0004", () => {
    expect(readdirSync(path.join(root, "supabase/migrations")).sort()).toEqual(["0001_drill_schema.sql", "0002_drill_grants_rls.sql", "0003_align_decisions.sql", "0004_qa_pr2_fixes.sql"]);
  });
});
