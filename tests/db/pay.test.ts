import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import * as confirm from "@/app/api/pay/confirm/route";
import * as days from "@/app/api/pay/days/route";
import * as decision from "@/app/api/pay/decision/route";
import * as differences from "@/app/api/pay/differences/route";
import * as entries from "@/app/api/pay/entries/route";
import * as undo from "@/app/api/pay/entries/[id]/undo/route";
import * as exportCsv from "@/app/api/pay/export/route";
import * as items from "@/app/api/pay/items/route";
import * as itemName from "@/app/api/pay/items/[id]/route";
import * as move from "@/app/api/pay/move/route";
import * as opening from "@/app/api/pay/opening/route";
import * as production from "@/app/api/pay/production/route";
import * as sections from "@/app/api/pay/sections/route";
import * as sectionName from "@/app/api/pay/sections/[id]/route";
import * as settleRoute from "@/app/api/pay/settle/route";
import * as values from "@/app/api/pay/values/route";
import * as preview from "@/app/api/pay/values/preview/route";
import { db } from "@/server/db";
import { confirmSetting, createItem, createSection, previewValues, saveValues } from "@/server/pay-changes";
import {
  addEntry, addOpening, answerDifference, changeDays, moveEmployee, saveDecision, saveProduction, settle, undoEntry, type PayActor,
} from "@/server/pay-days";
import { payValueSchema } from "@/server/pay-schemas";
import { getAccounts, getDaySheet, getEmployeePay, getEntryDay, getSettings, getSummary } from "@/server/pay-queries";
import { parseLocalDateTime, toDbDate } from "@/services/time";
import { addUser, call, signIn, wipe } from "./helpers";
import { testDatabaseUrl } from "./test-database";

const owner: PayActor = { id: "o", name: "Owner", role: "OWNER" };
const manager: PayActor = { id: "m", name: "Manager", role: "MANAGER" };
const NOW = parseLocalDateTime("2026-12-31T22:00");
const [PAPADAM, NOODLES, DELIVERY, SHOP] = ["start_papadam", "start_noodles", "start_delivery", "start_shop"];
const START = "2026-12-01";
const SEED = readFileSync("prisma/migrations/20261230120100_pay_starting_values/migration.sql", "utf8");
const seed = async () => {
  for (const statement of SEED.replace(/^--.*$/gm, "").split(";")) if (statement.trim()) await db.$executeRawUnsafe(statement);
};

type ValueInput = z.input<typeof payValueSchema>;
/** Saves like the page does: preview first, then confirm it. */
async function change(input: ValueInput, now = NOW) {
  const parsed = payValueSchema.parse(input);
  const shown = await previewValues(parsed, now);
  await saveValues(owner, { ...parsed, token: shown.token }, now);
  return shown;
}
const set = (key: string, subjectId: string | null, value: string | null, startDate = START) =>
  change({ key, subjectId, value, startDate } as ValueInput);

const BASICS = [3500, 3500, 3500, 2000, 3500, 3000, 2000, 2000];
let shiftId = "";
async function hire(no: string, sectionId: string, basic?: number) {
  const { id } = await db.employee.create({
    data: { employeeNo: no, deviceUserId: no, name: `Test ${no}`, joinDate: toDbDate("2026-01-01"), shiftId },
  });
  await set("section", id, sectionId);
  if (basic) await set("basic", id, String(basic));
  return id;
}
const attend = (employeeId: string, date: string, inAt = "08:00", outAt: string | null = "17:00") =>
  db.dailyAttendance.create({
    data: {
      employeeId, date: toDbDate(date), shiftId, dayType: "WORKING", status: outAt ? "PRESENT" : "MISSING_OUT", final: true, calculatedAt: NOW,
      firstIn: parseLocalDateTime(`${date}T${inAt}`), lastOut: outAt ? parseLocalDateTime(`${date}T${outAt}`) : null, workedMinutes: outAt ? 480 : 0,
    },
  });
const make = async (date: string, kg: [number, number, number], actor = manager, reason: string | null = null) =>
  saveProduction(actor, {
    sectionId: PAPADAM, date, reason,
    version: (await db.payDay.findUnique({ where: { sectionId_date: { sectionId: PAPADAM, date: toDbDate(date) } } }))?.version ?? 0,
    lines: ["start_amami", "start_baby", "start_special"].map((itemId, i) => ({ itemId, quantity: kg[i], employeeIds: [] })),
  }, NOW);
const act = (action: "APPROVE" | "LOCK" | "REOPEN", sectionId: string, date: string, actor = owner) =>
  changeDays(actor, { action, sectionId, dates: [date], reason: action === "REOPEN" ? "Mistake" : null }, NOW);
const sheet = async (date: string, sectionId = PAPADAM) => (await getDaySheet(sectionId, date))!;
const answer = async (date: string, accept: boolean) => {
  const { difference } = await sheet(date);
  await answerDifference(owner, { sectionId: PAPADAM, date, accept, reason: "Checked", token: difference!.token }, NOW);
};
const code = (value: string) => expect.objectContaining({ code: value });

beforeEach(async () => {
  await wipe();
  await seed();
  shiftId = (await db.shift.create({ data: { name: "Day", startMinute: 480, endMinute: 1020, workingDays: [0, 1, 2, 3, 4, 5, 6] } })).id;
});

describe("starting values", () => {
  it("are the agreed ones, and nothing else is filled in", async () => {
    const settings = await getSettings(NOW);
    const find = (name: string) => settings.sections.find((s) => s.name === name)!;
    expect(find("Papadam").items.map((i) => [i.name, i.rate.value])).toEqual([["Amami", "4000"], ["Baby", "5000"], ["Special", "5000"]]);
    expect(find("Noodles").items.map((i) => [i.name, i.rate.value])).toEqual([["Flour bag", "25000"], ["Bundle", "3000"]]);
    const values = (name: string) => Object.fromEntries(find(name).values.map((v) => [v.key, v.value]));
    expect(values("Delivery")).toEqual({ method: "HOURS", shiftStart: "450", shiftEnd: "990", dayPay: "200000", hourlyRate: "25000", partHour: "30" });
    expect(values("Shop")).toEqual({ method: "FIXED", shiftStart: "360", shiftEnd: "1080", dayPay: "150000" });
    expect(values("Papadam")).toEqual({ method: "GROUP", split: null, settlement: null });
    expect(Object.fromEntries(settings.company.map((v) => [v.key, v.value]))).toEqual({ minimumWage: "120000", normalHours: null, halfDay: null, late: null });
    expect(settings.confirmations.map((c) => [c.topic, c.confirmedAt])).toEqual(
      expect.arrayContaining(["split", "settlement", "meaning", "partHour", "halfDay", "late"].map((t) => [t, null])),
    );
  });

  it("never come back after the owner changed them, on a new deploy or a second run", async () => {
    await set("rate", "start_amami", "45");
    await db.paySection.update({ where: { id: SHOP }, data: { name: "Our shop" } });
    await confirmSetting(owner, { id: "partHour" }, NOW);
    const before = await getSettings(NOW);
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, stdio: "pipe" });
    await seed();
    expect(await getSettings(NOW)).toEqual(before);
    expect(before.sections[0].items[0].rate.value).toBe("4500");
  });
});

describe("papadam", () => {
  let crew: string[];
  beforeEach(async () => {
    crew = [];
    for (const [i, basic] of BASICS.entries()) crew.push(await hire(`T${i + 1}`, PAPADAM, basic));
    await set("split", PAPADAM, "EQUAL");
  });
  const everyone = (date: string) => Promise.all(crew.map((id) => attend(id, date)));
  const confirmAll = async () => {
    await set("settlement", PAPADAM, "MONTHLY");
    for (const id of ["split", "settlement"]) await confirmSetting(owner, { id }, NOW);
  };

  it("matches the Excel day: -820, and the balance goes from -1230 to -2050", async () => {
    const away = await hire("T9", PAPADAM, 3500);
    await everyone("2026-12-10");
    await make("2026-12-10", [202, 168, 114]);
    await addOpening(owner, { sectionId: PAPADAM, employeeId: null, amount: -123000, date: "2026-12-09", reason: "From Excel" }, NOW);
    const { day, balance } = await sheet("2026-12-10");
    expect(day).toMatchObject({ target: 2300000, value: 2218000, difference: -82000 });
    expect(balance).toMatchObject({ before: -123000, after: -205000 });
    expect(balance.people[crew[0]]).toBe(-10250);
    expect(balance.people[away]).toBeUndefined();
    await expect(addOpening(owner, { sectionId: PAPADAM, employeeId: crew[0], amount: 100, date: START, reason: "Both" }, NOW)).rejects.toEqual(code("oneOpening"));
  });

  it("splits in proportion to basic when set", async () => {
    await everyone("2026-12-10");
    await make("2026-12-10", [202, 168, 114]);
    await set("split", PAPADAM, "PROPORTIONAL");
    const { day, balance } = await sheet("2026-12-10");
    expect(day!.people.reduce((n, p) => n + p.share!, 0)).toBe(-82000);
    expect(Object.values(balance.people).reduce((n, c) => n + c, 0)).toBe(-82000);
  });

  it("uses each day's own rate when it changes in the middle of a month", async () => {
    for (const date of ["2026-12-10", "2026-12-11"]) {
      await everyone(date);
      await make(date, [100, 0, 0]);
    }
    const shown = await set("rate", "start_amami", "50", "2026-12-11");
    expect(shown.past).toBe(true);
    expect(shown.days.map((d) => d.date)).toEqual(["2026-12-11"]);
    expect(shown.days[0].people).toHaveLength(8);
    expect((await sheet("2026-12-10")).day!.value).toBe(400000);
    expect((await sheet("2026-12-11")).day!.value).toBe(500000);
  });

  it("starts a future change by itself", async () => {
    expect(await set("rate", "start_amami", "60", "2027-01-05")).toMatchObject({ past: false, days: [] });
    const rate = async (now: string) => (await getSettings(parseLocalDateTime(now))).sections[0].items[0].rate;
    expect(await rate("2027-01-04T23:59")).toMatchObject({ value: "4000", next: { value: "6000", startDate: "2027-01-05" } });
    expect(await rate("2027-01-05T00:01")).toMatchObject({ value: "6000", next: null });
  });

  it("keeps two changes on one date; the later one counts and both stay in the history", async () => {
    await set("rate", "start_amami", "45", "2026-12-10");
    await set("rate", "start_amami", "47.50", "2026-12-10");
    const rate = (await getSettings(NOW)).sections[0].items[0].rate;
    expect(rate.value).toBe("4750");
    expect(rate.history.map((h) => [h.oldValue, h.value, h.startDate, h.byName])).toEqual([
      ["4500", "4750", "2026-12-10", "Owner"],
      ["4000", "4500", "2026-12-10", "Owner"],
      [null, "4000", START, "Starting value"],
    ]);
    await expect(db.payValue.updateMany({ data: { value: "1" } })).rejects.toThrow(/append only/);
    await expect(db.payValue.deleteMany()).rejects.toThrow(/append only/);
  });

  it("does not save a past change without the preview that was shown", async () => {
    const input = payValueSchema.parse({ key: "rate", subjectId: "start_amami", value: "50", startDate: "2026-12-10" });
    await expect(saveValues(owner, input, NOW)).rejects.toEqual(code("needsConfirm"));
    const { token } = await previewValues(input, NOW);
    await everyone("2026-12-12");
    await make("2026-12-12", [1, 0, 0]);
    await expect(saveValues(owner, { ...input, token }, NOW)).rejects.toEqual(code("needsConfirm"));
    await expect(saveValues(owner, payValueSchema.parse({ key: "rate", subjectId: "start_amami", value: "40", startDate: "2027-01-01" }), NOW)).rejects.toEqual(code("noChange"));
  });

  it("leaves a locked day alone and offers the difference, which the owner accepts", async () => {
    await confirmAll();
    for (const date of ["2026-12-10", "2026-12-11"]) {
      await everyone(date);
      await make(date, [202, 168, 114]);
    }
    await act("APPROVE", PAPADAM, "2026-12-10", manager);
    await act("LOCK", PAPADAM, "2026-12-10");
    const copy = (await db.payDay.findFirstOrThrow({ where: { status: "LOCKED" } })).result;
    expect(copy).toMatchObject({ rules: { split: "EQUAL" }, lines: [{ rate: 4000 }, { rate: 5000 }, { rate: 5000 }] });

    const shown = await set("basic", crew[0], "3600", "2026-12-10");
    expect(shown.days.map((d) => [d.date, d.status])).toEqual([["2026-12-10", "LOCKED"], ["2026-12-11", "DRAFT"]]);
    // The draft day is recalculated; the locked one keeps its own numbers.
    expect((await sheet("2026-12-11")).day!.target).toBe(2310000);
    const locked = await sheet("2026-12-10");
    expect(locked.day!.target).toBe(2300000);
    expect(locked.difference!.people).toHaveLength(8);
    expect(locked.balance.after).toBe(-82000);

    await answer("2026-12-10", true);
    expect((await sheet("2026-12-10")).difference).toBeNull();
    expect((await db.payDay.findFirstOrThrow({ where: { status: "LOCKED" } })).result).toEqual(copy);
    const added = await db.payEntry.findMany({ where: { kind: "DAY_CHANGE" } });
    expect(added.filter((e) => e.account === "PAY").map((e) => [e.employeeId, e.component, e.cents])).toEqual([[crew[0], "base", 10000]]);
    expect(added.filter((e) => e.account === "RUNNING").reduce((n, e) => n + e.cents, 0)).toBe(-10000);
    expect((await getAccounts(PAPADAM, NOW))!.group).toBe(-82000 - 92000 - 10000);

    // Accepting is not repeated, and a second change offers only what is new.
    await expect(answer("2026-12-10", true)).rejects.toThrow();
    await set("basic", crew[0], "3700", "2026-12-10");
    expect((await sheet("2026-12-10")).difference!.people.find((p) => p.employeeId === crew[0])).toMatchObject({ payBefore: 360000, payAfter: 370000 });
  });

  it("changes nothing when the owner rejects a difference, and does not ask again", async () => {
    await everyone("2026-12-10");
    await make("2026-12-10", [202, 168, 114]);
    await act("APPROVE", PAPADAM, "2026-12-10");
    await set("rate", "start_amami", "50", "2026-12-10");
    await answer("2026-12-10", false);
    expect(await sheet("2026-12-10")).toMatchObject({ difference: null, day: { value: 2218000 }, balance: { after: -82000 } });
    expect(await db.payEntry.count()).toBe(0);
    // Back in draft, the day follows today's settings again.
    await act("REOPEN", PAPADAM, "2026-12-10");
    expect((await sheet("2026-12-10")).day!.value).toBe(2420000);
  });

  it("cannot be changed in the database once locked", async () => {
    await confirmAll();
    await everyone("2026-12-10");
    await make("2026-12-10", [1, 1, 1]);
    await act("APPROVE", PAPADAM, "2026-12-10");
    await act("LOCK", PAPADAM, "2026-12-10");
    await expect(db.payDay.updateMany({ data: { status: "DRAFT" } })).rejects.toThrow(/locked/);
    await expect(db.payDay.deleteMany()).rejects.toThrow(/locked/);
    await expect(act("REOPEN", PAPADAM, "2026-12-10")).rejects.toEqual(code("dayClosed"));
    // Production of a closed day: not by the manager, and by the owner only with a reason.
    await expect(make("2026-12-10", [2, 1, 1])).rejects.toEqual(code("dayClosed"));
    await expect(make("2026-12-10", [2, 1, 1], owner)).rejects.toEqual(code("invalid"));
    await make("2026-12-10", [2, 1, 1], owner, "Counted again");
    expect(await sheet("2026-12-10")).toMatchObject({ day: { value: 14000 }, difference: { blocked: false } });
    expect(await db.auditLog.findFirst({ where: { entity: "production", reason: "Counted again" } })).toMatchObject({ actorName: "Owner" });
  });

  it("cannot be locked while a setting that affects it is unconfirmed", async () => {
    await everyone("2026-12-10");
    await make("2026-12-10", [202, 168, 114]);
    await act("APPROVE", PAPADAM, "2026-12-10");
    await expect(act("LOCK", PAPADAM, "2026-12-10")).rejects.toEqual(code("unconfirmed"));
    await expect(confirmSetting(owner, { id: "settlement" }, NOW)).rejects.toEqual(code("notSet"));
    await confirmAll();
    await act("LOCK", PAPADAM, "2026-12-10");
    expect((await sheet("2026-12-10")).status).toBe("LOCKED");
  });

  it("cannot be approved while a decision is open, and records the reason", async () => {
    await everyone("2026-12-10");
    const forgot = await hire("T9", PAPADAM, 1000);
    await attend(forgot, "2026-12-10", "08:00", null);
    await make("2026-12-10", [202, 168, 114]);
    await expect(act("APPROVE", PAPADAM, "2026-12-10", manager)).rejects.toEqual(code("notReady"));
    await expect(saveDecision(manager, { employeeId: forgot, date: "2026-12-10", kind: "AMOUNT", amount: 500, reason: "Mine" }, NOW)).rejects.toEqual(code("forbidden"));
    await saveDecision(manager, { employeeId: forgot, date: "2026-12-10", kind: "FULL", reason: "Machine was off" }, NOW);
    expect((await sheet("2026-12-10")).day).toMatchObject({ target: 2400000, ready: true });
    expect(await db.auditLog.findFirst({ where: { entity: "payDecision" } })).toMatchObject({ reason: "Machine was off", actorName: "Manager" });
    await act("APPROVE", PAPADAM, "2026-12-10", manager);
  });

  it("moves someone to another section for one day only", async () => {
    await everyone("2026-12-10");
    await everyone("2026-12-11");
    await moveEmployee(manager, { employeeId: crew[7], date: "2026-12-10", sectionId: NOODLES, reason: "Help needed" });
    expect((await sheet("2026-12-10")).day!.people).toHaveLength(7);
    expect((await sheet("2026-12-10", NOODLES)).day!.people.map((p) => p.employeeId)).toEqual([crew[7]]);
    expect((await sheet("2026-12-11")).day!.people).toHaveLength(8);
    await moveEmployee(manager, { employeeId: crew[7], date: "2026-12-10", sectionId: null, reason: "Not needed" });
    expect((await sheet("2026-12-10")).day!.people).toHaveLength(8);
  });

  it("raises several basics at once after a preview", async () => {
    await hire("T9", PAPADAM);
    const all = (await db.employee.findMany()).map((e) => e.id);
    const input = { raise: "PERCENT", by: "10", employeeIds: all, startDate: "2027-01-01" } as const;
    await expect(saveValues(owner, payValueSchema.parse(input), NOW)).rejects.toEqual(code("needsConfirm"));
    const shown = await change(input);
    expect(shown.rows.map((r) => [r.oldValue, r.value]).sort()).toEqual(BASICS.map((b) => [String(b * 100), String(b * 110)]).sort());
    await change({ raise: "AMOUNT", by: "100", employeeIds: [crew[0]], startDate: "2027-01-01" });
    const basic = async (now: string) => (await getSettings(parseLocalDateTime(now))).employees.find((e) => e.id === crew[0])!.basic.value;
    expect(await basic("2026-12-31T10:00")).toBe("350000");
    expect(await basic("2027-01-01T10:00")).toBe("395000");
  });

  it("settles the running accounts once the whole period is locked", async () => {
    await confirmAll();
    await everyone("2026-12-10");
    await make("2026-12-10", [202, 168, 114]);
    const plan = async () => (await getAccounts(PAPADAM, NOW))!.settlement!;
    const run = async () => settle(owner, { sectionId: PAPADAM, to: "2026-12-31", token: (await plan()).token }, NOW);
    expect(await plan()).toMatchObject({ to: "2026-12-31", openDays: ["2026-12-10"] });
    await expect(run()).rejects.toEqual(code("notLocked"));
    await act("APPROVE", PAPADAM, "2026-12-10");
    await act("LOCK", PAPADAM, "2026-12-10");
    await expect(settle(owner, { sectionId: PAPADAM, to: "2026-12-30", token: "x" }, NOW)).rejects.toEqual(code("outOfRange"));
    await run();
    const accounts = (await getAccounts(PAPADAM, NOW))!;
    expect(accounts.group).toBe(0);
    expect(accounts.people.every((p) => p.cents === 0)).toBe(true);
    await expect(run()).rejects.toEqual(code("noChange"));
    const pay = (await getEmployeePay(crew[0], "2026-12", NOW))!;
    expect(pay.totals).toMatchObject({ base: 350000, share: -10250, settled: -10250 });
    expect(pay.running[0]).toMatchObject({ start: 0, end: 0 });
  });

  it("does not let two people overwrite each other's production", async () => {
    await everyone("2026-12-10");
    const save = (version: number) => saveProduction(manager, { sectionId: PAPADAM, date: "2026-12-10", reason: null, version, lines: [{ itemId: "start_amami", quantity: 5, employeeIds: [] }] }, NOW);
    await save(0);
    await expect(save(0)).rejects.toEqual(code("stale"));
    await save(1);
    expect(await db.productionEntry.count()).toBe(1);
  });
});

describe("the other sections", () => {
  it("pays noodles per person, with shared quantities, and items can be added or stopped", async () => {
    const [a, b, c] = [await hire("N1", NOODLES), await hire("N2", NOODLES), await hire("N3", NOODLES)];
    for (const id of [a, b, c]) await attend(id, "2026-12-10");
    const line = (itemId: string, quantity: number, ...employeeIds: string[]) => ({ itemId, quantity, employeeIds });
    const save = (version: number, date: string, lines: ReturnType<typeof line>[]) => saveProduction(manager, { sectionId: NOODLES, date, reason: null, version, lines }, NOW);
    await save(0, "2026-12-10", [line("start_flour_bag", 3, a), line("start_bundle", 10, b), line("start_flour_bag", 1, a, b, c)]);
    const pay = async () => (await sheet("2026-12-10", NOODLES)).day!.people.map((p) => p.pay);
    expect(await pay()).toEqual([75000 + 8334, 30000 + 8333, 8333]);
    // The meaning of a bundle must be confirmed before a day with bundles is locked.
    await act("APPROVE", NOODLES, "2026-12-10");
    await expect(act("LOCK", NOODLES, "2026-12-10")).rejects.toEqual(code("unconfirmed"));
    await set("meaning", "start_bundle", "One tied bundle");
    await confirmSetting(owner, { id: "bundle_meaning" }, NOW);
    await act("LOCK", NOODLES, "2026-12-10");

    const { id } = await createItem(owner, { sectionId: NOODLES, name: "Box", nameSi: null, unit: null });
    await attend(a, "2026-12-11");
    await save(0, "2026-12-11", [line(id, 2, a)]);
    expect((await sheet("2026-12-11", NOODLES)).day).toMatchObject({ ready: false, missing: [{ key: "rate", name: "Box" }] });
    await set("rate", id, "12.50");
    expect((await sheet("2026-12-11", NOODLES)).day!.people[0].pay).toBe(2500);
    await set("itemActive", id, "0", "2026-12-12");
    await expect(save(0, "2026-12-12", [line(id, 1, a)])).rejects.toEqual(code("invalid"));
    await expect(moveEmployee(manager, { employeeId: a, date: "2026-12-11", sectionId: SHOP, reason: "Too late" })).rejects.toEqual(code("hasProduction"));
  });

  it("pays delivery by the hour after the shift and the shop a fixed day", async () => {
    const driver = await hire("D1", DELIVERY);
    const keeper = await hire("K1", SHOP);
    for (const [date, out] of [["2026-12-08", "16:30"], ["2026-12-09", "17:30"], ["2026-12-10", "18:30"]]) await attend(driver, date, "07:30", out);
    await attend(keeper, "2026-12-10", "06:00", "18:00");
    const pay = (await getEmployeePay(driver, "2026-12", NOW))!;
    expect(pay.days.map((d) => d.person.pay)).toEqual([200000, 225000, 250000]);
    expect(pay.totals).toMatchObject({ base: 600000, hours: 75000 });
    const summary = await getSummary({ from: "2026-12-07", to: "2026-12-13" }, "2026-12-31");
    expect(summary.sections.map((s) => [s.name, s.sum.present, s.sum.base + s.sum.hours])).toEqual(
      expect.arrayContaining([["Delivery", 3, 675000], ["Shop", 1, 150000]]),
    );
  });

  it("can be created with any method and stopped from a date", async () => {
    const { id } = await createSection(owner, { name: "Packing", nameSi: null, method: "FIXED", startDate: START });
    const person = await hire("X1", id);
    await attend(person, "2026-12-10");
    expect((await sheet("2026-12-10", id)).day!.missing.map((m) => m.key).sort()).toEqual(["dayPay", "shiftEnd", "shiftStart"]);
    for (const [key, value] of [["shiftStart", "08:00"], ["shiftEnd", "17:00"], ["dayPay", "1234.56"]]) await set(key, id, value);
    expect((await sheet("2026-12-10", id)).day!.people[0].pay).toBe(123456);
    await set("active", id, "0", "2026-12-11");
    expect((await sheet("2026-12-11", id)).day).toBeNull();
    expect((await sheet("2026-12-10", id)).day!.people[0].pay).toBe(123456);
  });

  it("adds advances and other entries, and undoes them without deleting", async () => {
    const id = await hire("D1", DELIVERY);
    const { id: advance } = await addEntry(owner, { employeeId: id, kind: "ADVANCE", amount: 50000, date: "2026-12-10", reason: "Advance" }, NOW);
    await addEntry(owner, { employeeId: id, kind: "PLUS", amount: 1050, date: "2026-12-10", reason: "Bus fare" }, NOW);
    expect((await getEmployeePay(id, "2026-12", NOW))!.totals.other).toBe(-48950);
    await undoEntry(owner, advance, { reason: "Wrong person" });
    expect((await getEmployeePay(id, "2026-12", NOW))!.totals.other).toBe(1050);
    await expect(undoEntry(owner, advance, { reason: "Again" })).rejects.toEqual(code("invalid"));
    await expect(db.payEntry.deleteMany()).rejects.toThrow(/append only/);
  });
});

describe("pay roles", () => {
  const OWNER_ONLY = [
    ["POST values", values.POST, "POST"],
    ["POST values/preview", preview.POST, "POST"],
    ["POST sections", sections.POST, "POST"],
    ["PUT sections/:id", sectionName.PUT, "PUT"],
    ["POST items", items.POST, "POST"],
    ["PUT items/:id", itemName.PUT, "PUT"],
    ["POST confirm", confirm.POST, "POST"],
    ["POST differences", differences.POST, "POST"],
    ["POST entries", entries.POST, "POST"],
    ["POST entries/:id/undo", undo.POST, "POST"],
    ["POST opening", opening.POST, "POST"],
    ["POST settle", settleRoute.POST, "POST"],
  ] as const;
  const PRODUCTION = [
    ["PUT production", production.PUT, "PUT"],
    ["PUT decision", decision.PUT, "PUT"],
    ["DELETE decision", decision.DELETE, "DELETE"],
    ["PUT move", move.PUT, "PUT"],
    ["POST days", days.POST, "POST"],
  ] as const;

  it("are checked on the server for every change", async () => {
    const status = async (handler: Parameters<typeof call>[0], method: string, cookie?: string, body: unknown = {}) => (await call(handler, method, { body, cookie })).status;
    for (const role of ["OWNER", "MANAGER", "ACCOUNTANT"] as const) await addUser(role);
    const [o, m, a] = [await signIn("OWNER"), await signIn("MANAGER"), await signIn("ACCOUNTANT")];
    for (const [name, handler, method] of OWNER_ONLY) {
      expect([await status(handler, method), await status(handler, method, m), await status(handler, method, a), await status(handler, method, o)], name).toEqual([401, 403, 403, 400]);
    }
    for (const [name, handler, method] of PRODUCTION) {
      expect([await status(handler, method), await status(handler, method, a), await status(handler, method, m), await status(handler, method, o)], name).toEqual([401, 403, 400, 400]);
    }
    for (const action of ["LOCK", "REOPEN"]) {
      expect(await status(days.POST, "POST", m, { action, sectionId: SHOP, dates: [START], reason: "Because" })).toBe(403);
    }
    const query = `?section=${PAPADAM}&date=${START}`;
    const csv = async (cookie?: string) => (await call(exportCsv.GET, "GET", { query, cookie })).status;
    expect([await csv(), await csv(m), await csv(a), await csv(o)]).toEqual([401, 403, 200, 200]);
  });

  it("shows a manager the day without any amount", async () => {
    const id = await hire("T1", PAPADAM, 3517.31);
    await attend(id, "2026-12-10", "08:00", null);
    await make("2026-12-10", [202, 0, 0]);
    await saveDecision(owner, { employeeId: id, date: "2026-12-10", kind: "AMOUNT", amount: 98765, reason: "Agreed" }, NOW);
    const page = await getEntryDay("2026-12-10");
    const papadam = page.sections.find((s) => s.id === PAPADAM)!;
    expect(papadam.people[0]).toMatchObject({ decision: { kind: "AMOUNT" } });
    const text = JSON.stringify(page);
    for (const secret of ["98765", "351731", "4000", "5000", "120000", "rate", "basic", "cents", "base", "target", "share"]) expect(text).not.toContain(secret);
    await expect(saveDecision(manager, { employeeId: id, date: "2026-12-10", kind: "NONE", reason: "Mine now" }, NOW)).rejects.toEqual(code("forbidden"));
  });
});
