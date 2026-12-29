export type Role = "OWNER" | "MANAGER" | "ACCOUNTANT";

export type Permission =
  | "view"
  | "export"
  | "employees:write"
  | "shifts:write"
  | "attendance:write"
  | "targets:write"
  | "audit:view"
  | "users:manage"
  | "devices:manage";

const MANAGER: Permission[] = [
  "view",
  "export",
  "employees:write",
  "shifts:write",
  "attendance:write",
  "targets:write",
  "audit:view",
];

const GRANTS: Record<Role, readonly Permission[]> = {
  OWNER: [...MANAGER, "users:manage", "devices:manage"],
  MANAGER,
  ACCOUNTANT: ["view", "export", "audit:view"],
};

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[role]?.includes(permission) ?? false;
}
