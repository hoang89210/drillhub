import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computePositionDeltas, computeSettlement, type PositionObservation } from "../src/lib/monitor/calc";

const fixture = JSON.parse(
  readFileSync(path.resolve(__dirname, "../tests/fixtures/synthetic/observations.json"), "utf8"),
) as { label: string; positions: PositionObservation[]; settlements: PositionObservation[] };

describe("T2: generated fixture is synthetic and feeds the engine", () => {
  it("is explicitly labelled as invented data", () => {
    expect(fixture.label).toMatch(/SYNTHETIC/i);
  });
  it("produces finite deltas from the generated observations", () => {
    expect(computePositionDeltas(fixture.positions).every((r) => Number.isFinite(r.value))).toBe(true);
    expect(computeSettlement(fixture.settlements).rows.every((r) => Number.isFinite(r.value))).toBe(true);
  });
});
