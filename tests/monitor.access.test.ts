import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const sql = readFileSync(path.join(root, "supabase/migrations/0008_monitor_access.sql"), "utf8");

describe("M3 batch 1: access migration + surface", () => {
  it("adds project_member without touching amc_* or drill business tables", () => {
    expect(readdirSync(path.join(root, "supabase/migrations")).sort()).toContain("0008_monitor_access.sql");
    expect(sql).toMatch(/create table if not exists monitor\.project_member/);
    expect(sql).toMatch(/unique \(project_id, user_email\)/);
    const withoutComments = sql.replace(/--[^\n]*/g, "").toLowerCase();
    expect(withoutComments).not.toContain("amc_");
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).toMatch(/force row level security/);
  });

  it("keeps membership roles limited to viewer/monitoring/pm_supervision/contractor", () => {
    expect(sql).toMatch(/check \(role in \('viewer', 'monitoring', 'pm_supervision', 'contractor'\)\)/);
  });
});
