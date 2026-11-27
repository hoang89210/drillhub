export type Role = "admin" | "manager" | "viewer";

/**
 * DECISIONS #1 (unchanged by the monitoring pivot):
 *  - admin: everything, incl. threshold / recipient config
 *  - manager: view all + import + ack/resolve alerts (+ send test report)
 *  - viewer (TVGS / CĐT / nhà thầu thi công): read-only
 */
export type Permission = "view" | "import" | "resolve_alert" | "configure" | "send_report";

const MATRIX: Record<Role, Permission[]> = {
  admin: ["view", "import", "resolve_alert", "configure", "send_report"],
  manager: ["view", "import", "resolve_alert", "send_report"],
  viewer: ["view"],
};

export function can(role: Role | undefined | null, p: Permission): boolean {
  return !!role && (MATRIX[role] ?? []).includes(p);
}

export const ROLE_LABEL: Record<Role, string> = { admin: "Quản trị", manager: "Quản lý", viewer: "Chỉ xem" };
