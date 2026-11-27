#!/usr/bin/env node
// Generate SYNTHETIC observations for local engine tests. No client data, ever.
// Usage: node scripts/gen-fixture.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = path.resolve("tests/fixtures/synthetic");
const fixture = {
  label: "SYNTHETIC — invented numbers for tests, not client data",
  cycles: [
    { id: "c1", surveyedAt: "2026-01-01" },
    { id: "c2", surveyedAt: "2026-01-31" },
    { id: "c3", surveyedAt: "2026-03-02" },
  ],
  positions: [
    { instrumentId: "SYN-P1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", xM: 100, yM: 200, zM: 10 },
    { instrumentId: "SYN-P1", cycleId: "c2", surveyedAt: "2026-01-31", status: "obstructed" },
    { instrumentId: "SYN-P1", cycleId: "c3", surveyedAt: "2026-03-02", status: "ok", xM: 100.012, yM: 199.995, zM: 10.004 },
  ],
  settlements: [
    { instrumentId: "SYN-M1", cycleId: "c1", surveyedAt: "2026-01-01", status: "ok", zM: 10 },
    { instrumentId: "SYN-M1", cycleId: "c2", surveyedAt: "2026-01-31", status: "ok", zM: 9.99 },
    { instrumentId: "SYN-M1", cycleId: "c3", surveyedAt: "2026-03-02", status: "ok", zM: 9.98 },
  ],
};

mkdirSync(dir, { recursive: true });
const out = path.join(dir, "observations.json");
writeFileSync(out, JSON.stringify(fixture, null, 2) + "\n", "utf8");
console.log(`wrote ${out} (synthetic)`);
