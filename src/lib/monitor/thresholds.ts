import type { DerivedRow } from "./calc";

/** Threshold evaluation for the 3-level rules; never invents a threshold for a missing item. */
export interface Threshold {
  id: string;
  typeCode?: string;
  instrumentId?: string;
  quantity: string;
  unit: string;
  basis?: string;
  comparison?: "abs" | "gt" | "lt";
  level1?: number;
  level2?: number;
  level3?: number;
  validFrom: string;
  validTo?: string;
  condition?: { h_lt_m?: number; h_gt_m?: number };
  source?: string;
}

export interface AlertCandidate {
  instrumentId: string;
  cycleId: string;
  quantity: string;
  level: 1 | 2 | 3;
  value: number;
  thresholdValue: number;
  thresholdId: string;
  unit: string;
  action: "increase_frequency" | "notify" | "stop_work";
  dedupeKey: string;
  message: string;
}

export interface AlertContext {
  projectId: string;
  /** Instrument heights in metres, for conditions such as H < 30 m. */
  heightByInstrument?: Record<string, number>;
  typeByInstrument?: Record<string, string>;
  /** Cycle dates, used to enforce valid_from / valid_to when available. */
  surveyedAtByCycle?: Record<string, string>;
}

const FACTOR: Record<string, number> = { mm: 1, cm: 10, m: 1000 };

function inUnit(value: number, from: string, to: string): number {
  if (from === to) return value;
  const a = FACTOR[from], b = FACTOR[to];
  return a && b ? value * a / b : value;
}

function conditionMatches(t: Threshold, height: number | undefined): boolean {
  if (!t.condition || Object.keys(t.condition).length === 0) return true;
  if (height === undefined) return false; // never guess which branch applies
  if (t.condition.h_lt_m !== undefined && !(height < t.condition.h_lt_m)) return false;
  if (t.condition.h_gt_m !== undefined && !(height > t.condition.h_gt_m)) return false;
  return true;
}

function magnitude(value: number, basis: string): number {
  return basis === "abs" ? Math.abs(value) : value;
}

/** Threshold names in Excel/import omit the unit suffix; derived rows carry it. */
function normalizeQuantity(q: string): string {
  return q.replace(/_(mm|cm|m|ratio|percent|mm_month|m_month)$/i, "");
}

function quantityMatches(thresholdQuantity: string, derivedQuantity: string): boolean {
  const t = normalizeQuantity(thresholdQuantity);
  const d = normalizeQuantity(derivedQuantity);
  if (t === d) return true;
  // INC sheet stores one absolute limit for both directions.
  if (t === "max_disp_abs" && d.startsWith("max_disp_")) return true;
  return false;
}

/** One derived value can match at most one threshold at a time. */
export function evaluateAlerts(
  derived: DerivedRow[],
  thresholds: Threshold[],
  ctx: AlertContext,
): AlertCandidate[] {
  const out: AlertCandidate[] = [];
  for (const d of derived) {
    const typeCode = ctx.typeByInstrument?.[d.instrumentId];
    const candidates = thresholds.filter((t) => {
      if (!quantityMatches(t.quantity, d.quantity)) return false;
      if (t.instrumentId && t.instrumentId !== d.instrumentId) return false;
      if (!t.instrumentId && typeCode && t.typeCode && t.typeCode !== typeCode) return false;
      if (!t.instrumentId && !t.typeCode) return false;
      const when = ctx.surveyedAtByCycle?.[d.cycleId];
      if (when && (when < t.validFrom || (t.validTo !== undefined && when >= t.validTo))) return false;
      if (!conditionMatches(t, ctx.heightByInstrument?.[d.instrumentId])) return false;
      return true;
    });
    for (const t of candidates) {
      const levels: Array<[1 | 2 | 3, number | undefined]> = [[3, t.level3], [2, t.level2], [1, t.level1]];
      const exceeded = levels.find(([, level]) => level !== undefined &&
        magnitude(inUnit(d.value, d.unit, t.unit), t.comparison ?? "abs") >= magnitude(level!, t.comparison ?? "abs"));
      if (!exceeded || exceeded[1] === undefined) continue;
      const [level, rawThreshold] = exceeded;
      const action = level === 3 ? "stop_work" : level === 2 ? "notify" : "increase_frequency";
      const thresholdValue = inUnit(rawThreshold!, t.unit, d.unit);
      out.push({
        instrumentId: d.instrumentId, cycleId: d.cycleId, quantity: d.quantity, level,
        value: d.value, thresholdValue, thresholdId: t.id, unit: d.unit, action,
        dedupeKey: `${ctx.projectId}|${d.instrumentId}|${d.cycleId}|${d.quantity}|${t.id}`,
        message: `Cấp ${level}: ${d.quantity} = ${d.value.toFixed(2)} ${d.unit} (ngưỡng ${thresholdValue.toFixed(2)} ${d.unit})`,
      });
      break; // a derived value produces at most one alert
    }
  }
  return out;
}
