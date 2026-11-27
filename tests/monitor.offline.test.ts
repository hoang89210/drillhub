import { beforeEach, describe, expect, it, vi } from "vitest";

describe("M2 batch 2: offline queue (SYNTHETIC)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    });
  });

  it("enqueues, lists, removes and replays entries in order", async () => {
    const { enqueueEntry, listEntries, removeEntry, replayEntries } = await import("../src/lib/offline/queue");
    expect(listEntries()).toEqual([]);
    const a = enqueueEntry({ cycleNo: 1 });
    const b = enqueueEntry({ cycleNo: 2 });
    expect(listEntries().map((e) => e.id)).toEqual([a.id, b.id]);
    removeEntry(a.id);
    expect(listEntries().map((e) => e.id)).toEqual([b.id]);

    const order: number[] = [];
    enqueueEntry({ cycleNo: 3 });
    enqueueEntry({ cycleNo: 4 });
    const result = await replayEntries(async (payload) => {
      order.push((payload as { cycleNo: number }).cycleNo);
      return true;
    });
    expect(result).toEqual({ sent: 3, failed: 0 });
    expect(order).toEqual([2, 3, 4]);
    expect(listEntries()).toEqual([]);
  });

  it("keeps failed entries so nothing is silently dropped", async () => {
    const { enqueueEntry, listEntries, replayEntries } = await import("../src/lib/offline/queue");
    enqueueEntry({ cycleNo: 9 });
    const result = await replayEntries(async () => false);
    expect(result).toEqual({ sent: 0, failed: 1 });
    expect(listEntries()).toHaveLength(1);
  });
});
