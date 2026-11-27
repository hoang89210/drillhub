import "server-only";
import { generateSnapshot } from "@/lib/sim/seed";
import { simulateIotTick } from "@/lib/sim/iot";
import { todayBangkok } from "@/lib/util/dates";
import { MemoryRepository } from "./memory";
import { PostgresRepository } from "./postgres";
import type { DrillRepository } from "./repository";

/**
 * Repository factory — the single switch between data sources.
 *  - DATA_SOURCE=memory (default): SIMULATED Hanoi Metro Line 5 data, in memory, no DB needed.
 *  - DATA_SOURCE=postgres: Supabase schema `drill` via DATABASE_URL. ALL state (imports, sessions,
 *    alerts, IoT, reports, login limiter, revoked sessions) goes to Postgres. If the DB is not
 *    reachable the app REFUSES (DbUnavailableError -> HTTP 503 "DB_NOT_READY") — it never silently
 *    falls back to memory (QA PR2 bug 1).
 *  - Empty DB: the labelled is_demo simulated project is auto-seeded once (advisory lock,
 *    idempotent) when allowed — see demoSeedAllowed().
 */
const g = globalThis as unknown as { __drillRepo?: Promise<DrillRepository>; __pgRepo?: PostgresRepository };

export class DbUnavailableError extends Error {
  constructor(public readonly reason: string) {
    super(`DB_NOT_READY: ${reason}`);
    this.name = "DbUnavailableError";
  }
}

export function dataSource(): "memory" | "postgres" {
  return process.env.DATA_SOURCE === "postgres" ? "postgres" : "memory";
}

export function repositoryMode(): "memory" | "postgres" {
  return dataSource();
}

/**
 * DRILL_SEED_DEMO=1 force on, =0 force off; unset => on everywhere EXCEPT Vercel production
 * (VERCEL_ENV=production never auto-seeds unless explicitly DRILL_SEED_DEMO=1).
 */
export function demoSeedAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.DRILL_SEED_DEMO === "1") return true;
  if (env.DRILL_SEED_DEMO === "0") return false;
  return env.VERCEL_ENV !== "production";
}

function pgErrorCode(e: unknown): string {
  const c = (e as { code?: unknown })?.code;
  return typeof c === "string" && /^[A-Z0-9_]{2,20}$/.test(c) ? c : "connect_failed";
}

async function openPostgres(): Promise<DrillRepository> {
  if (!process.env.DATABASE_URL) throw new DbUnavailableError("not_configured");
  if (!g.__pgRepo) {
    g.__pgRepo = PostgresRepository.create({ connectionString: process.env.DATABASE_URL, schema: process.env.DB_SCHEMA || "drill", projectCode: process.env.DRILL_PROJECT_CODE || undefined });
  }
  const repo = g.__pgRepo;
  try {
    if (!(await repo.hasProject())) {
      await repo.ping(); // distinguishes "unreachable" from "empty"
      if (!demoSeedAllowed()) throw new DbUnavailableError("no_project");
      await repo.seedProject(generateSnapshot({ asOf: todayBangkok(), now: new Date() }), { onlyIfEmpty: true });
      if (!(await repo.hasProject())) throw new DbUnavailableError("no_project");
      console.log("[db] seeded SIMULATED demo project (is_demo=true)");
    }
  } catch (e) {
    if (e instanceof DbUnavailableError) throw e;
    console.error("[db] not ready:", pgErrorCode(e));
    throw new DbUnavailableError(pgErrorCode(e));
  }
  return repo;
}

export function getRepository(): Promise<DrillRepository> {
  if (!g.__drillRepo) {
    g.__drillRepo = (async (): Promise<DrillRepository> => {
      if (dataSource() === "postgres") return openPostgres();
      return new MemoryRepository(generateSnapshot({ asOf: todayBangkok(), now: new Date() }));
    })().catch((e) => {
      g.__drillRepo = undefined; // retry on the next request
      throw e;
    });
  }
  return g.__drillRepo;
}

/** Snapshot with the simulated IoT caught up to "now" (lazy tick) — demo project, demo rigs only. */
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
