import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const sql = readFileSync(path.join(root, "supabase/migrations/0009_monitor_fact.sql"), "utf8");
const summary = readFileSync(path.join(root, "src/lib/monitor/summary.ts"), "utf8");

describe("hybrid fact table + bounded dashboard query", () => {
  it("is listed after 0008 and stays additive", () => {
    expect(readdirSync(path.join(root, "supabase/migrations")).sort()).toEqual([
      "0001_drill_schema.sql", "0002_drill_grants_rls.sql", "0003_align_decisions.sql",
      "0004_qa_pr2_fixes.sql", "0006_monitor_schema.sql", "0007_monitor_field.sql",
      "0008_monitor_access.sql", "0009_monitor_fact.sql",
    ]);
    expect(sql).toMatch(/create table if not exists monitor\.fact_measurement/);
    expect(sql).toMatch(/create or replace function monitor\.refresh_fact_measurement/);
    const withoutComments = sql.replace(/--[^\n]*/g, "").toLowerCase();
    expect(withoutComments).not.toContain("amc_");
    expect(withoutComments).not.toMatch(/drop table/);
  });

  it("keeps raw meas_* as source and projects them into one narrow fact", () => {
    for (const table of ["meas_position", "meas_water", "meas_tilt", "meas_incl", "meas_crack"]) {
      expect(sql).toContain(table);
    }
    expect(sql).toContain("fact_measurement_natural_idx");
    expect(sql).toContain("fact_measurement_point_time_idx");
    expect(sql).not.toMatch(/unique\s*\([^)]*coalesce/);
  });

  it("forces RLS and does not invent thresholds", () => {
    expect(sql).toMatch(/force row level security/);
    expect(sql).toMatch(/create policy drill_app_all/);
    expect(sql).not.toMatch(/insert into monitor\.threshold_set/);
  });

  it("does not ship every derived row to the dashboard", () => {
    expect(summary).toContain("distinct on (d.instrument_id, d.quantity)");
    expect(summary).toContain("when 'piezometer' then 'water_level_m'");
    expect(summary).toContain("when 'settlement' then 'dz_base_mm'");
    expect(summary).not.toMatch(
      /from monitor\.derived d join monitor\.survey_cycle c on c\.id=d\.cycle_id\s+where c\.project_id=\$1 and d\.value is not null/,
    );
  });
});
