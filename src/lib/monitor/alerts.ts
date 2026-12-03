import "server-only";
import type { QueryResultRow } from "pg";
import { getPool } from "@/lib/data";
import type { DerivedRow } from "./calc";
import { evaluateAlerts, type Threshold } from "./thresholds";
import { chunk } from "./batchSql";

interface ThresholdRow extends QueryResultRow {
  id: string; type_code: string | null; instrument_id: string | null; quantity: string; unit: string;
  basis: string; comparison: string; level1: string | null; level2: string | null; level3: string | null;
  valid_from: Date; valid_to: Date | null; condition: Record<string, number>;
}
interface DerivedAlertRow extends QueryResultRow {
  instrument_id: string; cycle_id: string; quantity: string; value: string; unit: string;
}
interface InstrumentAlertRow extends QueryResultRow {
  id: string; type_code: string; height_m: string | null;
}
interface CycleAlertRow extends QueryResultRow { id: string; surveyed_at: Date }

const n = (v: string | null | undefined): number | undefined => {
  if (v === null || v === undefined) return undefined;
  const x = Number(v);
  return Number.isFinite(x) ? x : undefined;
};
const iso = (v: Date) => new Date(v).toISOString();

/** Re-evaluate all thresholds for one project. Email is ALWAYS dry-run until approved. */
export async function evaluateProjectAlerts(projectId: string, actor: string): Promise<{ opened: number; dryRun: number }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const [thresholdQ, derivedQ, instrumentQ, cycleQ] = await Promise.all([
      client.query<ThresholdRow>(
        `select * from monitor.threshold_set where project_id=$1`, [projectId],
      ),
      client.query<DerivedAlertRow>(
        // Server-only. A full workbook is ~29k derived rows. Do not send this result to the browser.
        `select d.instrument_id,d.cycle_id,d.quantity,d.value,d.unit
         from monitor.derived d join monitor.survey_cycle c on c.id=d.cycle_id
         where c.project_id=$1 and d.value is not null`, [projectId],
      ),
      client.query<InstrumentAlertRow>(
        `select id,type_code,height_m from monitor.instrument where project_id=$1`, [projectId],
      ),
      client.query<CycleAlertRow>(
        `select id,surveyed_at from monitor.survey_cycle where project_id=$1`, [projectId],
      ),
    ]);

    const thresholds: Threshold[] = thresholdQ.rows.map((t) => ({
      id: t.id, typeCode: t.type_code ?? undefined, instrumentId: t.instrument_id ?? undefined,
      quantity: t.quantity, unit: t.unit, basis: t.basis, comparison: t.comparison as Threshold["comparison"],
      level1: n(t.level1), level2: n(t.level2), level3: n(t.level3),
      validFrom: iso(t.valid_from), validTo: t.valid_to ? iso(t.valid_to) : undefined,
      condition: t.condition ?? {}, source: undefined,
    }));
    const derived: DerivedRow[] = derivedQ.rows.map((d) => ({
      instrumentId: d.instrument_id, cycleId: d.cycle_id, quantity: d.quantity,
      value: Number(d.value), unit: d.unit,
    }));
    const typeByInstrument: Record<string, string> = {};
    const heightByInstrument: Record<string, number> = {};
    for (const i of instrumentQ.rows) {
      typeByInstrument[i.id] = i.type_code;
      const h = n(i.height_m);
      if (h !== undefined) heightByInstrument[i.id] = h;
    }
    const surveyedAtByCycle: Record<string, string> = {};
    for (const c of cycleQ.rows) surveyedAtByCycle[c.id] = iso(c.surveyed_at);

    const alerts = evaluateAlerts(derived, thresholds, {
      projectId, typeByInstrument, heightByInstrument,
      ...(Object.keys(surveyedAtByCycle).length ? { surveyedAtByCycle } : {}),
    });
    let dryRun = 0;
    for (const part of chunk(alerts, 1000)) {
      const saved = await client.query(
        `with upserted as (
           insert into monitor.alert_event
             (id,project_id,instrument_id,cycle_id,threshold_set_id,level,quantity,value,threshold_value,unit,message,dedupe_key,status,action,opened_at,created_by)
           select gen_random_uuid(), $1, r.instrument_id, r.cycle_id, r.threshold_id, r.level, r.quantity,
                  r.value, r.threshold_value, r.unit, r.message, r.dedupe_key, 'open', r.action, now(), $2
             from unnest($3::uuid[], $4::uuid[], $5::uuid[], $6::int[], $7::text[], $8::numeric[], $9::numeric[], $10::text[], $11::text[], $12::text[], $13::text[])
               as r(instrument_id, cycle_id, threshold_id, level, quantity, value, threshold_value, unit, message, dedupe_key, action)
           on conflict (project_id, dedupe_key) where status <> 'resolved'
           do update set status = monitor.alert_event.status
           returning id, level, quantity, action
         )
         insert into monitor.notification_log (alert_id,channel,recipient,status,detail,sent_at,created_at)
         select id, 'email', 'dry-run@local', 'dry_run',
                json_build_object('level', level, 'quantity', quantity, 'action', action)::text,
                null, now()
           from upserted`,
        [
          projectId, actor,
          part.map((a) => a.instrumentId),
          part.map((a) => a.cycleId),
          part.map((a) => a.thresholdId),
          part.map((a) => a.level),
          part.map((a) => a.quantity),
          part.map((a) => a.value),
          part.map((a) => a.thresholdValue),
          part.map((a) => a.unit),
          part.map((a) => a.message),
          part.map((a) => a.dedupeKey),
          part.map((a) => a.action),
        ],
      );
      dryRun += saved.rowCount ?? part.length;
    }
    if (alerts.length) {
      await client.query(
        `insert into monitor.audit_log (actor,action,table_name,row_key,before,after,at)
         values ($1,'evaluate','alert_event',$2,null,$3,now())`,
        [actor, projectId, JSON.stringify({ opened: alerts.length, channel: "dry_run" })],
      );
    }
    await client.query("commit");
    return { opened: alerts.length, dryRun };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
