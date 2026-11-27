import "server-only";
import { DbUnavailableError, dataSource, getPool } from "@/lib/data";
import { pgErrorCode } from "@/lib/data/pg";
import { MONITOR_MIGRATION, MONITOR_TABLES } from "./schema";
import { type MonitorStatus, monitorStatusFor } from "./status";

export type MonitorState = { mode: "memory" } | { mode: "postgres"; status: MonitorStatus } | { mode: "postgres"; dbError: string };

/** For pages: never throws. Memory mode has no monitor store yet (M1). */
export async function getMonitorState(): Promise<MonitorState> {
  if (dataSource() !== "postgres") return { mode: "memory" };
  try {
    return { mode: "postgres", status: await monitorStatusFor(getPool()) };
  } catch (e) {
    return { mode: "postgres", dbError: e instanceof DbUnavailableError ? e.reason : pgErrorCode(e) };
  }
}

export { MONITOR_MIGRATION, MONITOR_TABLES };
