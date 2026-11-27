import type { AlertEvent } from "@/lib/domain/types";

/** GET /api/alerts ?status= filter (QA P1: "ack" was ignored / acked events missing from the API). */
export const ALERT_STATUS_FILTERS = { open: ["open"], ack: ["ack"], resolved: ["resolved"], active: ["open", "ack"], all: ["open", "ack", "resolved"] } as const;
export type AlertStatusFilter = keyof typeof ALERT_STATUS_FILTERS;

export const isAlertStatusFilter = (s: string | null): s is AlertStatusFilter => s !== null && Object.prototype.hasOwnProperty.call(ALERT_STATUS_FILTERS, s);

export function alertsResponse(events: AlertEvent[], status: AlertStatusFilter | null) {
  const body: Record<string, unknown> = {
    open: events.filter((e) => e.status === "open"),
    ack: events.filter((e) => e.status === "ack"),
    resolved: events.filter((e) => e.status === "resolved"),
  };
  if (status) {
    const allow = new Set<string>(ALERT_STATUS_FILTERS[status]);
    body.status = status;
    body.events = events.filter((e) => allow.has(e.status));
  }
  return body;
}
