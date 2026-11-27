import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(path.resolve(__dirname, "../supabase/migrations/0006_monitor_schema.sql"), "utf8");
const tables = [...sql.matchAll(/create table if not exists monitor\.(\w+)/g)].map((m) => m[1]);
const statements = sql.replace(/--.*$/gm, ""); // drop comments before checking forbidden references

describe("M1 T1: monitor schema migration", () => {
  it("creates all 24 M1 tables in the 4 layers", () => {
    expect(tables).toHaveLength(24);
    expect(tables).toEqual([
      "project", "project_party", "standard_ref", "instrument_type", "instrument",
      "control_point", "threshold_set", "instrument_baseline", "equipment",
      "survey_cycle", "import_batch", "meas_position", "meas_incl", "meas_tilt",
      "meas_water", "meas_crack", "site_note", "reference_value",
      "derived", "derived_cycle", "alert_event", "report_export",
      "notification_log", "audit_log",
    ]);
  });

  it("replaces the generic reading table with one table per measure kind", () => {
    expect(sql).toContain("drop table if exists monitor.reading");
    expect(tables).not.toContain("reading");
    for (const t of ["meas_position", "meas_incl", "meas_tilt", "meas_water", "meas_crack"]) {
      expect(tables).toContain(t);
    }
    expect(sql).not.toMatch(/create table[^\n]*\breading\b/);
  });

  it("keeps baseline per instrument, not per survey cycle", () => {
    expect(sql).toMatch(/alter table monitor\.survey_cycle drop column if exists is_baseline/);
    expect(tables).toContain("instrument_baseline");
  });

  it("stores time-effective, conditional thresholds with their own unit", () => {
    expect(sql).toMatch(/create table if not exists monitor\.threshold_set[\s\S]*?condition jsonb/);
    expect(sql).toMatch(/check \(valid_to is null or valid_to > valid_from\)/);
  });

  it("seeds the 10 instrument types including slab_crack, without inventing thresholds", () => {
    for (const code of ["prism", "inclinometer", "crane_base", "crane_tilt", "settlement",
      "crack_gauge", "piezometer", "kingpost_tilt", "strut", "slab_crack"]) {
      expect(sql).toContain(`('${code}'`);
    }
    expect(sql).not.toMatch(/insert into monitor\.threshold_set/);
  });

  it("never touches drilling data, amc_* tables, or schema drill", () => {
    expect(statements.toLowerCase()).not.toContain("amc_");
    expect(statements).not.toMatch(/drill\./);
    expect(sql).toContain("create schema if not exists monitor");
  });

  it("enables and forces RLS with a drill_app policy on every monitor table", () => {
    expect(sql).toMatch(/alter table monitor\.%I enable row level security/);
    expect(sql).toMatch(/alter table monitor\.%I force row level security/);
    expect(sql).toMatch(/create policy drill_app_all on monitor\.%I for all to drill_app/);
    expect(sql).toMatch(/grant select, insert, update, delete on all tables in schema monitor to drill_app/);
  });

  it("uses expression UNIQUE as indexes, never as table constraints (Postgres 42601)", () => {
    expect(sql).not.toMatch(/unique\s*\([^)]*coalesce[\s\S]/);
    expect(sql).toContain("create unique index if not exists reference_value_natural_key_idx");
    expect(sql).toContain("create unique index if not exists derived_natural_key_idx");
    expect(sql).toContain("create unique index if not exists import_batch_project_sha_idx");
  });

  it("is written to be re-runnable", () => {
    expect(sql.match(/create table if not exists/g)?.length).toBe(24);
    expect(sql).toContain("where not exists (select 1 from monitor.instrument_type");
    expect(sql).toContain("add column if not exists");
  });
});
