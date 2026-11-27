export type Role = "admin" | "manager" | "viewer";

/**
 * DECISIONS #1:
 *  - admin: everything, incl. alert-rule & recipient config
 *  - manager: view all + import + resolve alerts (+ send test report)
 *  - viewer/EPC: read-only dashboard & reports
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

export const ROLE_LABEL: Record<Role, string> = { admin: "Quản trị", manager: "Quản lý", viewer: "Xem (EPC)" };
