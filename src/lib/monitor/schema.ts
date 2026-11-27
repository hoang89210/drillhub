/** Schema `monitor` (migration 0006). Kept in sync with supabase/migrations/0006_monitor_schema.sql. */
export const MONITOR_SCHEMA = "monitor";
export const MONITOR_MIGRATION = "0006_monitor_schema";
export const MONITOR_TABLES = [
  "project",
  "instrument_type",
  "instrument",
  "control_point",
  "threshold_set",
  "survey_cycle",
  "reading",
  "derived",
  "alert_event",
  "site_note",
  "import_batch",
  "report_export",
] as const;
export type MonitorTable = (typeof MONITOR_TABLES)[number];
