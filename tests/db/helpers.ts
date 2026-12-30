import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { createUser } from "@/server/users";
import type { Role } from "@/services/permissions";
import { toDbDate } from "@/services/time";

export const PASSWORD = "test-password-123";

export async function wipe() {
  await db.$executeRawUnsafe(`TRUNCATE "User","Session","Account","Verification","Shift","Holiday","Employee",
    "Device","PunchEvent","DailyAttendance","AttendanceCorrection","Product","DailyTarget","AuditLog","DeviceUserLink","PunchReview","DeviceJob","DeviceUser",
    "PaySection","PayItem","PayValue","PayConfirmation","PaySectionMove","PayDecision","ProductionEntry","ProductionWorker","PayDay","PayDayChange","PayEntry" CASCADE`);
}

export const addUser = (role: Role) =>
  createUser(db, { name: role, email: `${role.toLowerCase()}@example.test`, role, password: PASSWORD });

/** Signs in for real and returns the session cookie. */
export async function signIn(role: Role, password = PASSWORD): Promise<string> {
  const response = await auth.api.signInEmail({
    body: { email: `${role.toLowerCase()}@example.test`, password },
    asResponse: true,
  });
  if (!response.ok) throw new Error(`Sign in failed: ${response.status}`);
  return response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

type Handler = (request: Request, context: { params: Promise<never> }) => Promise<Response>;

export function call(
  handler: Handler,
  method: string,
  options: { cookie?: string; body?: unknown; id?: string; origin?: string; query?: string } = {},
) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.origin) headers.set("origin", options.origin);
  return handler(
    new Request(`http://localhost:3000/api/test${options.query ?? ""}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    // Same as Next.js: undefined for routes without an [id].
    { params: Promise.resolve(options.id ? { id: options.id } : undefined) as Promise<never> },
  );
}

export async function addWorkplace() {
  const shift = await db.shift.create({
    data: { name: "Day", startMinute: 480, endMinute: 1020, breakMinutes: 60, graceMinutes: 10, workingDays: [0, 1, 2, 3, 4, 5, 6] },
  });
  const employee = await db.employee.create({
    data: { employeeNo: "E1", deviceUserId: "1", name: "Test One", joinDate: toDbDate("2020-01-01"), shiftId: shift.id },
  });
  const device = await db.device.create({ data: { serial: "D1", name: "Gate" } });
  return { shift, employee, device };
}
