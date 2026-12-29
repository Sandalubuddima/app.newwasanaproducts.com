import { describe, expect, it } from "vitest";
import { toCsv } from "@/services/csv";
import { assertDemoAllowed } from "@/services/demo-guard";
import { flagPunchTime, isClockOff, isDeviceOnline } from "@/services/devices";
import { jobState, retryAt } from "@/services/device-jobs";
import { createRateLimiter } from "@/server/rate-limit";
import { can } from "@/services/permissions";
import { overallProgress, targetProgress } from "@/services/targets";
import { addMonths, colomboDate, isDateString, monthRange, parseLocalDateTime } from "@/services/time";
import { en } from "@/i18n/en";
import { si } from "@/i18n/si";

describe("Colombo time", () => {
  it("changes day at 18:30 UTC", () => {
    expect(colomboDate(new Date("2026-12-28T18:29:59Z"))).toBe("2026-12-28");
    expect(colomboDate(new Date("2026-12-28T18:30:00Z"))).toBe("2026-12-29");
    expect(parseLocalDateTime("2026-12-29T00:00").toISOString()).toBe("2026-12-28T18:30:00.000Z");
  });
  it("handles months and bad dates", () => {
    expect(monthRange("2028-02").to).toBe("2028-02-29");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(isDateString("2026-02-30")).toBe(false);
  });
});

describe("targets", () => {
  it("rounds down and completes only at the target", () => {
    expect(targetProgress(1000, 999)).toEqual({ percent: 99, completed: false });
    expect(targetProgress(100, 100)).toEqual({ percent: 100, completed: true });
    expect(targetProgress(100, 29)).toEqual({ percent: 29, completed: false });
  });
  it("does not let one big result hide another", () => {
    expect(overallProgress([{ target: 10, completed: 30 }, { target: 10, completed: 0 }])).toBe(50);
    expect(overallProgress([])).toBe(0);
  });
});

describe("roles", () => {
  it("limits each role", () => {
    expect(can("OWNER", "users:manage")).toBe(true);
    expect(can("MANAGER", "users:manage")).toBe(false);
    expect(can("MANAGER", "attendance:write")).toBe(true);
    expect(can("ACCOUNTANT", "export")).toBe(true);
    for (const p of ["employees:write", "shifts:write", "attendance:write", "targets:write", "users:manage"] as const) {
      expect(can("ACCOUNTANT", p)).toBe(false);
    }
    expect(can("HACKER" as never, "view")).toBe(false);
  });
});

describe("CSV", () => {
  it("escapes quotes, commas and formulas", () => {
    expect(toCsv([["a,b", 'c"d', "=1+1", 5, null]])).toBe(`\uFEFF"a,b","c""d",'=1+1,5,\r\n`);
  });
});

describe("device", () => {
  it("is offline when silent for over 10 minutes or never seen", () => {
    const now = new Date("2026-12-29T10:00:00Z");
    expect(isDeviceOnline(new Date("2026-12-29T09:55:00Z"), now)).toBe(true);
    expect(isDeviceOnline(new Date("2026-12-29T09:49:00Z"), now)).toBe(false);
    expect(isDeviceOnline(null, now)).toBe(false);
  });
  it("warns only when the clock is more than 2 minutes off", () => {
    expect([null, 0, 120, -120].map(isClockOff)).toEqual([false, false, false, false]);
    expect([121, -121].map(isClockOff)).toEqual([true, true]);
  });
  it("flags future and very old punch times", () => {
    const now = new Date("2026-12-29T10:00:00Z");
    expect(flagPunchTime(new Date("2026-12-29T10:05:00Z"), now)).toBeNull();
    expect(flagPunchTime(new Date("2026-12-29T10:05:01Z"), now)).toBe("FUTURE");
    expect(flagPunchTime(new Date("2026-11-15T10:00:00Z"), now)).toBeNull();
    expect(flagPunchTime(new Date("2026-11-14T09:59:59Z"), now)).toBe("OLD");
  });
});

describe("rate limiter", () => {
  it("blocks after the limit and frees up in the next window", () => {
    const hit = createRateLimiter(2, 60_000);
    expect([hit("a", 0), hit("a", 1), hit("a", 30_000)]).toEqual([0, 0, 30]);
    expect(hit("b", 30_000)).toBe(0);
    expect(hit("a", 60_000)).toBe(0);
  });
});

describe("demo data guard", () => {
  const local = { DATABASE_URL: "postgresql://me@localhost:5432/x", BETTER_AUTH_URL: "http://localhost:3000" };
  it("only allows a local setup", () => {
    expect(() => assertDemoAllowed(local)).not.toThrow();
    expect(() => assertDemoAllowed({ ...local, NODE_ENV: "production" })).toThrow();
    expect(() => assertDemoAllowed({ ...local, BETTER_AUTH_URL: "https://app.newwasanaproducts.com" })).toThrow();
    expect(() => assertDemoAllowed({ ...local, DATABASE_URL: "postgresql://me@db.example.com/x" })).toThrow();
    expect(() => assertDemoAllowed({})).toThrow();
  });
});

describe("translations", () => {
  it("have no empty text and real Sinhala", () => {
    for (const [key, value] of Object.entries(si)) {
      expect(value, key).toBeTruthy();
      expect(en[key as keyof typeof en], key).toBeTruthy();
    }
    expect(Object.keys(si).sort()).toEqual(Object.keys(en).sort());
  });
});

describe("device jobs", () => {
  const now = new Date("2026-12-29T10:00:00Z");
  it("retries later each time and gives up after 5 or when a person is needed", () => {
    const minutes = [1, 2, 3, 4, 5].map((n) => {
      const next = retryAt(n, "machine_offline", now);
      return next && (next.getTime() - now.getTime()) / 60_000;
    });
    expect(minutes).toEqual([0.5, 2, 10, 30, null]);
    expect(retryAt(1, "conflict", now)).toBeNull();
  });
  it("shows a job whose lease has ended as waiting", () => {
    const job = { type: "UPSERT_USER", status: "SENDING", leaseUntil: new Date("2026-12-29T10:01:00Z") } as const;
    expect(jobState(job, now)).toBe("SENDING");
    expect(jobState(job, new Date("2026-12-29T10:02:00Z"))).toBe("WAITING");
    expect(jobState({ ...job, type: "DELETE_USER", status: "DONE" }, now)).toBe("REMOVED");
  });
});
