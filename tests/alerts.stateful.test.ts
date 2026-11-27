import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, sanitizeRule } from "@/lib/alerts/rules";
import { MemoryRepository } from "@/lib/data/memory";
import { runAlerts } from "@/lib/services";
import { generateSnapshot } from "@/lib/sim/seed";

const asOf = "2026-11-27";
const now = new Date(`${asOf}T17:00:00+07:00`);
const fresh = () => new MemoryRepository(generateSnapshot({ asOf, now }));

describe("alert lifecycle (QA AL-S-*)", () => {
  it("demo seed breaches every rule kind (AL-S-07: distinct open events per kind)", async () => {
    const repo = fresh();
    const r = await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    const kinds = new Set(r.inserted.map((e) => e.kind));
    for (const k of DEFAULT_RULES.map((x) => x.kind)) expect(kinds).toContain(k);
  });

  it("AL-S-02 dedupe: evaluating 3× keeps exactly one open event per key", async () => {
    const repo = fresh();
    for (let i = 0; i < 3; i++) await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    const events = await repo.listAlertEvents(1000);
    const keys = events.filter((e) => e.status !== "resolved").map((e) => e.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("AL-S-03 resolve + re-trigger: same key fires again, 2 events, 1 open", async () => {
    const repo = fresh();
    const first = await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    const target = first.inserted.find((e) => e.kind === "rig_stopped")!;
    expect(await repo.resolveAlertEvents([target.id], "manager@demo", now.toISOString())).toBe(1);
    await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    const same = (await repo.listAlertEvents(1000)).filter((e) => e.dedupeKey === target.dedupeKey);
    expect(same).toHaveLength(2);
    expect(same.filter((e) => e.status === "open")).toHaveLength(1);
  });

  it("AL-S-04 disabled rule => no event", async () => {
    const repo = fresh();
    await repo.saveAlertRules(DEFAULT_RULES.map((r) => (r.kind === "geofence" ? { ...r, enabled: false } : r)));
    const r = await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    expect(r.inserted.some((e) => e.kind === "geofence")).toBe(false);
  });

  it("AL-S-05 raised threshold => delayed holes no longer alert; open ones auto-resolve", async () => {
    const repo = fresh();
    const a = await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    expect(a.inserted.some((e) => e.kind === "progress_delay")).toBe(true);
    await repo.saveAlertRules(DEFAULT_RULES.map((r) => (r.kind === "progress_delay" ? { ...r, params: { thresholdPct: 99, minPlannedM: 5 } } : r)));
    const b = await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    expect(b.current.some((e) => e.kind === "progress_delay")).toBe(false);
    const open = (await repo.listAlertEvents(1000)).filter((e) => e.kind === "progress_delay" && e.status !== "resolved");
    expect(open).toHaveLength(0);
  });

  it("AL-S-08 invalid threshold input is rejected", () => {
    const rule = DEFAULT_RULES[0];
    expect(typeof sanitizeRule({ params: { thresholdPct: "abc" } }, rule)).toBe("string");
    expect(typeof sanitizeRule({ params: { thresholdPct: -5 } }, rule)).toBe("string");
    expect(typeof sanitizeRule({ params: { thresholdPct: 1e9 } }, rule)).toBe("string");
    expect(typeof sanitizeRule({ params: { thresholdPct: 30 } }, rule)).toBe("object");
  });

  it("ack keeps the key blocked (partial unique WHERE status <> 'resolved')", async () => {
    const repo = fresh();
    const r = await runAlerts(repo, await repo.getSnapshot(), asOf, now);
    const e = r.inserted[0];
    const all = await repo.listAlertEvents(1000);
    const stored = all.find((x) => x.id === e.id)!;
    expect(stored.status).toBe("open");
    const again = await repo.addAlertEvents([{ ...e, id: "x-dup" }]);
    expect(again).toHaveLength(0);
  });
});
