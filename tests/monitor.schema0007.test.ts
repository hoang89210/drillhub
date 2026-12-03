import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const sql = readFileSync(path.join(root, "supabase/migrations/0007_monitor_field.sql"), "utf8");

describe("M2 batch 2: migration 0007", () => {
  it("is listed after 0006 and stays additive", () => {
    expect(readdirSync(path.join(root, "supabase/migrations")).sort()).toEqual([
      "0001_drill_schema.sql", "0002_drill_grants_rls.sql", "0003_align_decisions.sql",
      "0004_qa_pr2_fixes.sql", "0006_monitor_schema.sql", "0007_monitor_field.sql",
      "0008_monitor_access.sql", "0009_monitor_fact.sql",
    ]);
    expect(sql).toMatch(/create table if not exists monitor\.attachment/);
    expect(sql).toMatch(/create table if not exists monitor\.leveling_obs/);
    expect(sql).toMatch(/create table if not exists monitor\.control_point_value/);
    const withoutComments = sql.replace(/--[^\n]*/g, "").toLowerCase();
    expect(withoutComments).not.toContain("amc_");
    expect(sql).not.toMatch(/drop table/i);
  });

  it("enables force RLS with drill_app policy on new tables", () => {
    expect(sql).toMatch(/force row level security/);
    expect(sql).toMatch(/create policy drill_app_all/);
  });

  it("seeds the leveling instrument type without inventing thresholds", () => {
    expect(sql).toContain("('leveling'");
    expect(sql).not.toMatch(/insert into monitor\.threshold_set/);
  });
});
