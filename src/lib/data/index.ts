import "server-only";
import { generateSnapshot } from "@/lib/sim/seed";
import { simulateIotTick } from "@/lib/sim/iot";
import { todayBangkok } from "@/lib/util/dates";
import { MemoryRepository } from "./memory";
import type { DrillRepository } from "./repository";

/**
 * Repository factory — the single switch between data sources.
 *  - DATA_SOURCE=memory (default): SIMULATED Hanoi Metro Line 5 data, in memory, no DB needed.
 *  - DATA_SOURCE=postgres: Supabase schema `drill` via DATABASE_URL (adapter lands with the DB).
 * Pages, alerts and reports never know which one is active.
 */
const g = globalThis as unknown as { __drillRepo?: Promise<DrillRepository> };

export function dataSource(): "memory" | "postgres" {
  return process.env.DATA_SOURCE === "postgres" ? "postgres" : "memory";
}

/** What actually serves pages right now (may differ from DATA_SOURCE while the adapter is pending). */
export function repositoryMode(): "memory" | "postgres" | "memory-fallback" {
  return dataSource() === "postgres" ? "memory-fallback" : "memory";
}

export function getRepository(): Promise<DrillRepository> {
  if (!g.__drillRepo) {
    g.__drillRepo = (async (): Promise<DrillRepository> => {
      // Postgres adapter (src/lib/data/postgres.ts) is being verified against the Supabase schema;
      // until it is wired, DATA_SOURCE=postgres keeps the app usable on SIMULATED data (banner + /api/health say so).
      return new MemoryRepository(generateSnapshot({ asOf: todayBangkok(), now: new Date() }));
    })().catch((e) => {
      g.__drillRepo = undefined;
      throw e;
    });
  }
  return g.__drillRepo;
}

/** Snapshot with the simulated IoT caught up to "now" (lazy tick). */
export async function getLiveSnapshot(now: Date = new Date()) {
  const repo = await getRepository();
  let snap = await repo.getSnapshot();
  if (snap.project.isDemo) {
    const fresh = simulateIotTick(snap, now);
    if (fresh.length) {
      await repo.addIotReadings(fresh);
      snap = await repo.getSnapshot();
    }
  }
  return { repo, snap };
}
