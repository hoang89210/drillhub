import { DEFAULT_RULES } from "@/lib/alerts/rules";
import type { AlertEvent, AlertRule, DailyReportRecord, DataSnapshot, ImportMappingProfile, IotApiKeyRecord, IotDeviceConfig, IotReading, StoredImportFile } from "@/lib/domain/types";
import { newId } from "@/lib/util/id";
import {
  type DrillRepository,
  type ImportBatch,
  type ImportBatchRecord,
  type ImportResult,
  coreKey,
  sessionKey,
  soilKey,
  sptKey,
} from "./repository";

/**
 * In-memory repository seeded with SIMULATED data. Used when no database is configured
 * (local dev, tests, previews before the DB exists). Lives per server instance and resets
 * on restart / cold start.
 */
export class MemoryRepository implements DrillRepository {
  readonly kind = "memory" as const;
  private snap: DataSnapshot;
  private rules: AlertRule[] = structuredClone(DEFAULT_RULES);
  private events: AlertEvent[] = [];
  private reports: DailyReportRecord[] = [];
  private batches: ImportBatchRecord[] = [];

  constructor(seed: DataSnapshot) {
    this.snap = structuredClone(seed);
    for (const rig of this.snap.rigs) {
      const last = this.snap.iot.filter((r) => r.rigCode === rig.code).reduce<IotReading | undefined>((a, r) => (!a || r.ts > a.ts ? r : a), undefined);
      if (last && !rig.lastSeenAt) Object.assign(rig, { lastSeenAt: last.ts, lastLat: last.lat, lastLon: last.lon }, last.status ? { status: last.status } : {});
    }
  }

  async getSnapshot(): Promise<DataSnapshot> {
    return { ...structuredClone(this.snap), iotDevices: structuredClone(this.devices) };
  }

  async importBatch(batch: ImportBatch, record: Omit<ImportBatchRecord, "result">): Promise<ImportResult> {
    // Build the next state completely, then swap: any throw leaves the old state (atomic).
    const next = structuredClone(this.snap);
    const upsert = <T, I>(list: T[], items: I[], key: (x: T | I) => string, make: (i: I, prev?: T) => T) => {
      const idx = new Map(list.map((x, i) => [key(x), i]));
      let inserted = 0;
      let updated = 0;
      for (const it of items) {
        const i = idx.get(key(it));
        if (i === undefined) {
          idx.set(key(it), list.length);
          list.push(make(it));
          inserted++;
        } else {
          list[i] = make(it, list[i]);
          updated++;
        }
      }
      return { inserted, updated };
    };
    const result: ImportResult = {
      rigs: upsert(next.rigs, batch.rigs, (x) => x.code, (i, p) => ({ ...p, ...dropEmpty(i), code: i.code, status: i.status ?? p?.status ?? "idle", supplier: i.supplier || p?.supplier || "" })),
      boreholes: upsert(next.boreholes, batch.boreholes, (x) => x.code, (i, p) => ({ ...p, ...dropEmpty(i) }) as typeof i),
      sessions: upsert(next.sessions, batch.sessions, sessionKey, (i, p) => ({ ...i, id: p?.id ?? newId() })),
      soilLayers: upsert(next.soilLayers, batch.soilLayers, soilKey, (i, p) => ({ ...i, id: p?.id ?? newId() })),
      sptTests: upsert(next.sptTests, batch.sptTests, sptKey, (i, p) => ({ ...i, id: p?.id ?? newId() })),
      coreRuns: upsert(next.coreRuns, batch.coreRuns, coreKey, (i, p) => ({ ...i, id: p?.id ?? newId() })),
    };
    this.snap = next;
    this.batches.push({ ...record, result, hasFile: false });
    return result;
  }

  async listImportBatches(limit = 50): Promise<ImportBatchRecord[]> {
    return [...this.batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async addIotReadings(readings: IotReading[]): Promise<boolean[]> {
    const seen = new Set(this.snap.iot.map((r) => `${r.rigCode}|${r.ts}`));
    const flags = readings.map((r) => {
      const k = `${r.rigCode}|${r.ts}`;
      if (seen.has(k)) return false;
      seen.add(k);
      this.snap.iot.push(r);
      return true;
    });
    // Rig position/status follow the NEWEST reading only (out-of-order data never moves a rig back).
    for (const r of readings) {
      const rig = this.snap.rigs.find((x) => x.code === r.rigCode);
      if (!rig || (rig.lastSeenAt && rig.lastSeenAt >= r.ts)) continue;
      rig.lastSeenAt = r.ts;
      rig.lastLat = r.lat;
      rig.lastLon = r.lon;
      if (r.status) rig.status = r.status;
    }
    const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString(); // keep memory bounded
    this.snap.iot = this.snap.iot.filter((r) => r.ts >= cutoff);
    return flags;
  }

  async listAlertRules(): Promise<AlertRule[]> {
    return structuredClone(this.rules);
  }

  async saveAlertRules(rules: AlertRule[]): Promise<void> {
    this.rules = structuredClone(rules);
  }

  async listAlertEvents(limit = 200): Promise<AlertEvent[]> {
    return [...this.events].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map((e) => ({ ...e }));
  }

  async addAlertEvents(events: AlertEvent[]): Promise<AlertEvent[]> {
    const open = new Set(this.events.filter((e) => e.status !== "resolved").map((e) => e.dedupeKey));
    const fresh: AlertEvent[] = [];
    for (const e of events) {
      if (open.has(e.dedupeKey)) continue; // partial unique (dedupe_key) WHERE status <> 'resolved'

      open.add(e.dedupeKey);
      fresh.push({ ...e, status: "open" });
    }
    this.events.push(...fresh);
    return fresh;
  }

  async ackAlertEvents(ids: string[], by: string, at: string): Promise<number> {
    const set = new Set(ids);
    let n = 0;
    for (const e of this.events) {
      if (set.has(e.id) && e.status === "open") {
        e.status = "ack";
        e.ackAt = at;
        e.ackBy = by;
        n++;
      }
    }
    return n;
  }

  async resolveAlertEvents(ids: string[], by: string, at: string): Promise<number> {
    const set = new Set(ids);
    let n = 0;
    for (const e of this.events) {
      if (set.has(e.id) && e.status !== "resolved") {
        e.status = "resolved";
        e.resolvedAt = at;
        e.resolvedBy = by;
        n++;
      }
    }
    return n;
  }

  async autoResolve(ruleIds: string[], stillActive: Set<string>, at: string, by = "auto"): Promise<number> {
    const rules = new Set(ruleIds);
    let n = 0;
    for (const e of this.events) {
      if (e.status !== "resolved" && rules.has(e.ruleId) && !stillActive.has(e.dedupeKey)) {
        e.status = "resolved";
        e.resolvedAt = at;
        e.resolvedBy = by;
        n++;
      }
    }
    return n;
  }

  private loginFailures: { key: string; at: string }[] = [];
  private revoked = new Map<string, string>();

  async wasReportSent(date: string): Promise<boolean> {
    return this.reports.some((r) => r.date === date && !r.isTest && r.status === "sent");
  }

  async recordLoginFailure(keyHash: string, at: string): Promise<void> {
    this.loginFailures.push({ key: keyHash, at });
    if (this.loginFailures.length > 5000) this.loginFailures.splice(0, 1000);
  }

  async countLoginFailures(keyHash: string, sinceIso: string): Promise<number> {
    return this.loginFailures.filter((f) => f.key === keyHash && f.at >= sinceIso).length;
  }

  async revokeSession(jti: string, expiresAt: string): Promise<void> {
    this.revoked.set(jti, expiresAt);
  }

  async isSessionRevoked(jti: string): Promise<boolean> {
    return this.revoked.has(jti);
  }

  async addDailyReport(rec: DailyReportRecord): Promise<void> {
    this.reports.push(rec);
  }

  async listDailyReports(limit = 50): Promise<DailyReportRecord[]> {
    return [...this.reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  // ---- admin data sources ----
  private devices: IotDeviceConfig[] = [];
  private keys: { rec: IotApiKeyRecord; hash: string }[] = [];
  private profiles: ImportMappingProfile[] = [];
  private files = new Map<string, StoredImportFile>();

  async hasDataSourceTables(): Promise<boolean> {
    return true;
  }

  async listIotDevices(): Promise<IotDeviceConfig[]> {
    return structuredClone(this.devices);
  }

  async saveIotDevice(cfg: IotDeviceConfig): Promise<void> {
    this.devices = [...this.devices.filter((d) => d.deviceId !== cfg.deviceId), structuredClone(cfg)];
  }

  async listIotKeys(): Promise<IotApiKeyRecord[]> {
    return this.keys.map((k) => ({ ...k.rec })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createIotKey(rec: IotApiKeyRecord, keyHash: string): Promise<void> {
    if (this.keys.some((k) => k.hash === keyHash)) throw new Error("duplicate key hash");
    this.keys.push({ rec: { ...rec }, hash: keyHash });
  }

  async revokeIotKey(id: string, by: string, at: string): Promise<number> {
    const k = this.keys.find((x) => x.rec.id === id && !x.rec.revokedAt);
    if (!k) return 0;
    Object.assign(k.rec, { revokedAt: at, revokedBy: by });
    return 1;
  }

  async findIotKeyByHash(keyHash: string): Promise<IotApiKeyRecord | null> {
    const k = this.keys.find((x) => x.hash === keyHash && !x.rec.revokedAt);
    return k ? { ...k.rec } : null;
  }

  async touchIotKey(id: string, at: string): Promise<void> {
    const k = this.keys.find((x) => x.rec.id === id);
    if (k) k.rec.lastUsedAt = at;
  }

  async listMappingProfiles(): Promise<ImportMappingProfile[]> {
    return structuredClone(this.profiles).sort((a, b) => a.name.localeCompare(b.name));
  }

  async saveMappingProfile(p: ImportMappingProfile): Promise<ImportMappingProfile> {
    const prev = this.profiles.find((x) => x.name === p.name);
    const saved = prev ? { ...p, id: prev.id, createdAt: prev.createdAt, createdBy: prev.createdBy } : p;
    this.profiles = [...this.profiles.filter((x) => x.name !== p.name), structuredClone(saved)];
    return structuredClone(saved);
  }

  async deleteMappingProfile(id: string): Promise<number> {
    const n = this.profiles.length;
    this.profiles = this.profiles.filter((x) => x.id !== id);
    return n - this.profiles.length;
  }

  async saveImportFile(batchId: string, file: StoredImportFile): Promise<void> {
    this.files.set(batchId, { ...file, bytes: new Uint8Array(file.bytes) });
    const b = this.batches.find((x) => x.id === batchId);
    if (b) b.hasFile = true;
  }

  async getImportFile(batchId: string): Promise<StoredImportFile | null> {
    const f = this.files.get(batchId);
    return f ? { ...f, bytes: new Uint8Array(f.bytes) } : null;
  }
}

function dropEmpty<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}
