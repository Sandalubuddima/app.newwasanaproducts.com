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
  | "devices:manage"
  /** Typing in what was made, one-day moves, day decisions. Shows no amounts. */
  | "production:write"
  /** Seeing any amount, rate or basic */
  | "pay:view"
  | "pay:manage";

const MANAGER: Permission[] = [
  "view",
  "export",
  "employees:write",
  "shifts:write",
  "attendance:write",
  "targets:write",
  "audit:view",
  "production:write",
];

const GRANTS: Record<Role, readonly Permission[]> = {
  OWNER: [...MANAGER, "users:manage", "devices:manage", "pay:view", "pay:manage"],
  MANAGER,
  ACCOUNTANT: ["view", "export", "audit:view", "pay:view"],
};

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[role]?.includes(permission) ?? false;
}
