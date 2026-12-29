import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as correction from "@/app/api/attendance/correction/route";
import * as exportCsv from "@/app/api/attendance/export/route";
import * as recalculate from "@/app/api/attendance/recalculate/route";
import * as deviceKey from "@/app/api/devices/[id]/key/route";
import * as deviceItem from "@/app/api/devices/[id]/route";
import * as devices from "@/app/api/devices/route";
import * as punchLink from "@/app/api/punches/link/route";
import * as punchReview from "@/app/api/punches/review/route";
import * as employees from "@/app/api/employees/route";
import * as employee from "@/app/api/employees/[id]/route";
import * as holidays from "@/app/api/holidays/route";
import * as holiday from "@/app/api/holidays/[id]/route";
import * as products from "@/app/api/products/route";
import * as product from "@/app/api/products/[id]/route";
import * as shifts from "@/app/api/shifts/route";
import * as shift from "@/app/api/shifts/[id]/route";
import * as targets from "@/app/api/targets/route";
import * as target from "@/app/api/targets/[id]/route";
import * as users from "@/app/api/users/route";
import * as user from "@/app/api/users/[id]/route";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import type { Role } from "@/services/permissions";
import { addUser, call, PASSWORD, signIn, wipe } from "./helpers";

const ROLES: Role[] = ["OWNER", "MANAGER", "ACCOUNTANT"];
const cookies = {} as Record<Role, string>;

// An empty body reaches validation (400) only when the role check has passed.
const WRITES = [
  ["POST /employees", employees.POST, "POST"],
  ["PUT /employees/:id", employee.PUT, "PUT"],
  ["POST /shifts", shifts.POST, "POST"],
  ["PUT /shifts/:id", shift.PUT, "PUT"],
  ["POST /holidays", holidays.POST, "POST"],
  ["PUT /attendance/correction", correction.PUT, "PUT"],
  ["DELETE /attendance/correction", correction.DELETE, "DELETE"],
  ["POST /attendance/recalculate", recalculate.POST, "POST"],
  ["POST /products", products.POST, "POST"],
  ["PUT /products/:id", product.PUT, "PUT"],
  ["POST /targets", targets.POST, "POST"],
  ["PUT /targets/:id", target.PUT, "PUT"],
  ["POST /punches/link", punchLink.POST, "POST"],
  ["DELETE /punches/link", punchLink.DELETE, "DELETE"],
  ["POST /punches/review", punchReview.POST, "POST"],
] as const;
const DELETES = [
  ["DELETE /holidays/:id", holiday.DELETE],
  ["DELETE /targets/:id", target.DELETE],
] as const;
const OWNER_ONLY = [
  ["POST /users", users.POST, "POST"],
  ["PUT /users/:id", user.PUT, "PUT"],
  ["POST /devices", devices.POST, "POST"],
  ["PUT /devices/:id", deviceItem.PUT, "PUT"],
] as const;

describe("role access", () => {
  beforeAll(async () => {
    await wipe();
    for (const role of ROLES) {
      await addUser(role);
      cookies[role] = await signIn(role);
    }
  });

  it.each(WRITES)("%s: owner and manager only", async (_name, handler, method) => {
    expect((await call(handler, method, { body: {} })).status).toBe(401);
    expect((await call(handler, method, { body: {}, cookie: cookies.ACCOUNTANT })).status).toBe(403);
    expect((await call(handler, method, { body: {}, cookie: cookies.MANAGER })).status).toBe(400);
    expect((await call(handler, method, { body: {}, cookie: cookies.OWNER })).status).toBe(400);
  });

  it.each(DELETES)("%s: owner and manager only", async (_name, handler) => {
    expect((await call(handler, "DELETE", { id: "none" })).status).toBe(401);
    expect((await call(handler, "DELETE", { id: "none", cookie: cookies.ACCOUNTANT })).status).toBe(403);
    expect((await call(handler, "DELETE", { id: "none", cookie: cookies.MANAGER })).status).toBe(404);
  });

  it.each(OWNER_ONLY)("%s: owner only", async (_name, handler, method) => {
    expect((await call(handler, method, { body: {} })).status).toBe(401);
    expect((await call(handler, method, { body: {}, cookie: cookies.MANAGER })).status).toBe(403);
    expect((await call(handler, method, { body: {}, cookie: cookies.ACCOUNTANT })).status).toBe(403);
    expect((await call(handler, method, { body: {}, cookie: cookies.OWNER })).status).toBe(400);
  });

  it.each([
    ["POST", deviceKey.POST],
    ["DELETE", deviceKey.DELETE],
  ])("%s /devices/:id/key: owner only", async (method, handler) => {
    expect((await call(handler, method, { id: "none" })).status).toBe(401);
    expect((await call(handler, method, { id: "none", cookie: cookies.MANAGER })).status).toBe(403);
    expect((await call(handler, method, { id: "none", cookie: cookies.ACCOUNTANT })).status).toBe(403);
    expect((await call(handler, method, { id: "none", cookie: cookies.OWNER })).status).toBe(404);
  });

  it("lets every role export, but nobody who is signed out", async () => {
    const query = "?date=2026-01-01";
    expect((await call(exportCsv.GET, "GET", { query })).status).toBe(401);
    for (const role of ROLES) {
      const response = await call(exportCsv.GET, "GET", { query, cookie: cookies[role] });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/csv");
    }
  });

  it("rejects requests from another website", async () => {
    const options = { body: {}, cookie: cookies.OWNER };
    expect((await call(shifts.POST, "POST", { ...options, origin: "https://evil.example" })).status).toBe(403);
    expect((await call(shifts.POST, "POST", { ...options, origin: "http://localhost:3000" })).status).toBe(400);
  });
});

describe("logins", () => {
  beforeEach(async () => {
    await wipe();
    await addUser("OWNER");
  });

  it("has no public sign-up", async () => {
    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ name: "x", email: "x@example.test", password: PASSWORD }),
      }),
    );
    expect(response.ok).toBe(false);
    expect(await db.user.count()).toBe(1);
  });

  it("does not let users change their own role", async () => {
    await addUser("ACCOUNTANT");
    const cookie = await signIn("ACCOUNTANT");
    await auth.handler(
      new Request("http://localhost:3000/api/auth/update-user", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000", cookie },
        body: JSON.stringify({ name: "Accountant", role: "OWNER" }),
      }),
    );
    const row = await db.user.findUniqueOrThrow({ where: { email: "accountant@example.test" } });
    expect(row.role).toBe("ACCOUNTANT");
  });

  it("signs a user out and blocks them when turned off", async () => {
    const manager = await addUser("MANAGER");
    const [owner, managerCookie] = [await signIn("OWNER"), await signIn("MANAGER")];
    const body = { name: "M", role: "MANAGER", active: false };
    expect((await call(user.PUT, "PUT", { id: manager.id, cookie: owner, body })).status).toBe(200);
    expect((await call(shifts.POST, "POST", { cookie: managerCookie, body: {} })).status).toBe(401);
    await expect(signIn("MANAGER")).rejects.toThrow();
  });

  it("does not let the owner lock themselves out", async () => {
    const owner = await db.user.findFirstOrThrow();
    const cookie = await signIn("OWNER");
    const response = await call(user.PUT, "PUT", { id: owner.id, cookie, body: { name: "O", role: "MANAGER", active: true } });
    expect(response.status).toBe(409);
  });

  it("creates a user who can sign in", async () => {
    const cookie = await signIn("OWNER");
    const body = { name: "A", email: "Accountant@example.test", role: "ACCOUNTANT", password: PASSWORD };
    expect((await call(users.POST, "POST", { cookie, body })).status).toBe(200);
    expect((await call(users.POST, "POST", { cookie, body })).status).toBe(409);
    expect(await signIn("ACCOUNTANT")).toBeTruthy();
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain(PASSWORD);
  });
});
