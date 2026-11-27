import type {
  AlertEvent,
  AlertRule,
  Borehole,
  CoreRun,
  DailyReportRecord,
  DataSnapshot,
  DrillSession,
  IotReading,
  Rig,
  SoilLayer,
  SptTest,
} from "@/lib/domain/types";

/** A validated batch of rows ready to be persisted (produced by an ingest adapter). */
export interface ImportBatch {
  rigs: Rig[];
  boreholes: Borehole[];
  sessions: Omit<DrillSession, "id">[];
  soilLayers: Omit<SoilLayer, "id">[];
  sptTests: Omit<SptTest, "id">[];
  coreRuns: Omit<CoreRun, "id">[];
}

/** Per entity: rows inserted vs updated (upsert by natural key, see DECISIONS #4). */
export interface ImportResult {
  rigs: { inserted: number; updated: number };
  boreholes: { inserted: number; updated: number };
  sessions: { inserted: number; updated: number };
  soilLayers: { inserted: number; updated: number };
  sptTests: { inserted: number; updated: number };
  coreRuns: { inserted: number; updated: number };
}

export interface ImportBatchRecord {
  id: string;
  filename: string;
  createdAt: string;
  uploadedBy: string;
  rowsTotal: number;
  rowsOk: number;
  rowsError: number;
  errors: { sheet: string; row: number; column?: string; severity: string; message: string }[];
  result?: ImportResult;
}

/**
 * Data-access layer. Pages, the alert engine and reports only talk to this interface,
 * so the simulated in-memory source can be replaced by Postgres or a vendor feed
 * without touching business logic. Implementations must make importBatch atomic.
 */
export interface DrillRepository {
  readonly kind: "memory" | "postgres";
  getSnapshot(): Promise<DataSnapshot>;

  /** Upsert all rows atomically (one transaction) and record the import_batch. */
  importBatch(batch: ImportBatch, record: Omit<ImportBatchRecord, "result">): Promise<ImportResult>;
  listImportBatches(limit?: number): Promise<ImportBatchRecord[]>;
  /** Insert readings; (rig, ts) already stored => not inserted. Returns one "inserted?" flag per input. */
  addIotReadings(readings: IotReading[]): Promise<boolean[]>;

  listAlertRules(): Promise<AlertRule[]>;
  saveAlertRules(rules: AlertRule[]): Promise<void>;
  listAlertEvents(limit?: number): Promise<AlertEvent[]>;
  /**
   * Insert events whose dedupeKey has no OPEN event (partial unique index semantics:
   * the same key can fire again after it was resolved). Returns the inserted events.
   */
  addAlertEvents(events: AlertEvent[]): Promise<AlertEvent[]>;
  /** Acknowledge open events (status open -> ack). Ack'd events still block their dedupe key. */
  ackAlertEvents(ids: string[], by: string, at: string): Promise<number>;
  /** Resolve open events by id (manual) — returns how many changed. */
  resolveAlertEvents(ids: string[], by: string, at: string): Promise<number>;
  /** Resolve open events of the given rules whose dedupeKey is not in `stillActive` (auto). */
  autoResolve(ruleIds: string[], stillActive: Set<string>, at: string, by?: string): Promise<number>;

  addDailyReport(rec: DailyReportRecord): Promise<void>;
  /** True when a real (status "sent", non-test) report exists for the day — dry-run/failed don't count. */
  wasReportSent(date: string): Promise<boolean>;

  // Auth state shared across serverless instances when on Postgres (QA PR2 #5/#7).
  recordLoginFailure(keyHash: string, at: string): Promise<void>;
  countLoginFailures(keyHash: string, sinceIso: string): Promise<number>;
  revokeSession(jti: string, expiresAt: string): Promise<void>;
  isSessionRevoked(jti: string): Promise<boolean>;
  listDailyReports(limit?: number): Promise<DailyReportRecord[]>;
}

/** Upsert keys (DECISIONS #4). */
export const sessionKey = (s: Pick<DrillSession, "date" | "shift" | "rigCode" | "boreholeCode">) => [s.date, s.shift, s.rigCode, s.boreholeCode].join("|");
export const soilKey = (l: Pick<SoilLayer, "boreholeCode" | "fromDepth">) => `${l.boreholeCode}|${l.fromDepth.toFixed(2)}`;
export const sptKey = (t: Pick<SptTest, "boreholeCode" | "depth">) => `${t.boreholeCode}|${t.depth.toFixed(2)}`;
export const coreKey = (c: Pick<CoreRun, "boreholeCode" | "fromDepth">) => `${c.boreholeCode}|${c.fromDepth.toFixed(2)}`;
