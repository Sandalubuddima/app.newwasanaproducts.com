import type { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { payOf } from "@/services/pay";
import { isPeriodEnd } from "@/services/pay-period";
import { can, type Role } from "@/services/permissions";
import { colomboDate, fromDbDate, toDbDate, type DateString } from "@/services/time";
import { ApiError } from "./api-error";
import { audit, type Actor } from "./audit";
import type { Tx } from "./db";
import { fingerprint } from "./pay-changes";
import { loadPay, payStart, payTransaction, preparePay, type Difference, type PayContext } from "./pay-load";
import type {
  changeAnswerSchema, dayActionSchema, decisionSchema, entrySchema, moveSchema, openingSchema, productionSchema,
  removeDecisionSchema, settleSchema, undoSchema,
} from "./pay-schemas";

export type PayActor = Actor & { role: Role };

const mayManage = (actor: PayActor) => can(actor.role, "pay:manage");
const by = (actor: Actor) => ({ byUserId: actor.id, byName: actor.name });
const onDay = (ctx: PayContext, sectionId: string, date: DateString) => `${ctx.sections.find((s) => s.id === sectionId)?.name ?? ""} · ${date}`;

/** Draft days are open. After approval only the owner may correct, with a reason, and the difference is then shown to accept or reject. */
function checkOpen(ctx: PayContext, actor: PayActor, sectionId: string | null, date: DateString, reason: string | null) {
  if (!sectionId || ctx.statusOf(sectionId, date) === "DRAFT") return;
  if (!mayManage(actor)) throw new ApiError("dayClosed");
  if (!reason || reason.length < 3) throw new ApiError("invalid", ["reason"]);
}

export function saveProduction(actor: PayActor, input: z.output<typeof productionSchema>, now = new Date()) {
  const { sectionId, date, lines, reason } = input;
  return payTransaction(async (tx) => {
    if (date > colomboDate(now)) throw new ApiError("outOfRange", ["date"]);
    const ctx = await loadPay({ from: date, to: date }, tx);
    const day = ctx.current(sectionId, date);
    if (!day) throw new ApiError("notFound");
    checkOpen(ctx, actor, sectionId, date, reason);
    if ((ctx.storedDay(sectionId, date)?.version ?? 0) !== input.version) throw new ApiError("stale");

    const { method } = day.rules;
    const items = new Set(day.lines.map((l) => l.itemId));
    const people = new Set(day.people.map((p) => p.employeeId));
    if (method !== "GROUP" && method !== "PIECE") throw new ApiError("invalid", ["sectionId"]);
    for (const line of lines) {
      const workersFit = method === "GROUP" ? line.employeeIds.length === 0 : line.employeeIds.length > 0 && line.employeeIds.every((id) => people.has(id));
      if (!items.has(line.itemId) || !workersFit) throw new ApiError("invalid", ["lines"]);
    }
    if (method === "GROUP" && new Set(lines.map((l) => l.itemId)).size !== lines.length) throw new ApiError("invalid", ["lines"]);

    const itemName = new Map(day.lines.map((l) => [l.itemId, l.name]));
    const nameOf = new Map(ctx.employees.map((e) => [e.id, `${e.employeeNo} ${e.name}`]));
    const describe = (list: { itemId: string; quantity: number; employeeIds: string[] }[]) => ({
      lines: list.map((l) => ({ item: itemName.get(l.itemId) ?? l.itemId, quantity: l.quantity, employees: l.employeeIds.map((id) => nameOf.get(id)) })),
    });
    const before = ctx.production(sectionId, date).map((p) => ({ itemId: p.itemId, quantity: p.quantity.toNumber(), employeeIds: p.workers.map((w) => w.employeeId) }));
    // Zero papadam is a real answer ("nothing was made"); zero for one person is the same as no entry.
    const keep = lines.filter((l) => method === "GROUP" || l.quantity > 0);

    const where = { sectionId, date: toDbDate(date) };
    await tx.productionEntry.deleteMany({ where });
    for (const { itemId, quantity, employeeIds } of keep) {
      await tx.productionEntry.create({
        data: { ...where, itemId, quantity, byUserId: actor.id, workers: { create: employeeIds.map((employeeId) => ({ employeeId })) } },
      });
    }
    await tx.payDay.upsert({
      where: { sectionId_date: where },
      create: { ...where, version: 1 },
      update: { version: { increment: 1 } },
    });
    await audit(tx, actor, {
      action: "update",
      entity: "production",
      entityId: sectionId,
      label: onDay(ctx, sectionId, date),
      reason: reason ?? undefined,
      before: describe(before),
      after: describe(keep),
    });
  });
}

const personLabel = (ctx: PayContext, employeeId: string, date: DateString) => {
  const employee = ctx.employees.find((e) => e.id === employeeId);
  if (!employee) throw new ApiError("notFound");
  return `${employee.employeeNo} ${employee.name} · ${date}`;
};

export async function saveDecision(actor: PayActor, input: z.output<typeof decisionSchema>, now = new Date()) {
  const { employeeId, date, kind, reason } = input;
  await preparePay(date, now);
  return payTransaction(async (tx) => {
    const ctx = await loadPay({ from: date, to: date }, tx);
    const label = personLabel(ctx, employeeId, date);
    const sectionId = ctx.sectionOf(employeeId, date);
    const day = sectionId ? ctx.current(sectionId, date) : null;
    const status = ctx.attendance(employeeId, date)?.status;
    // Nothing to decide for piece work, nor for someone who is absent or still at work: that is an attendance correction.
    if (!day || day.rules.method === "PIECE" || (status !== "PRESENT" && status !== "MISSING_OUT")) throw new ApiError("invalid", ["kind"]);
    checkOpen(ctx, actor, sectionId, date, reason);
    const before = ctx.decision(employeeId, date);
    if ((kind === "AMOUNT" || before?.kind === "AMOUNT") && !mayManage(actor)) throw new ApiError("forbidden");

    const where = { employeeId, date: toDbDate(date) };
    const values = { kind, cents: kind === "AMOUNT" ? input.amount! : null, reason, ...by(actor) };
    await tx.payDecision.upsert({ where: { employeeId_date: where }, create: { ...where, ...values }, update: values });
    await audit(tx, actor, {
      action: before ? "update" : "create", entity: "payDecision", entityId: employeeId, label, reason,
      before: before && { kind: before.kind, cents: before.cents },
      after: { kind, cents: values.cents },
    });
  });
}

export function removeDecision(actor: PayActor, input: z.output<typeof removeDecisionSchema>) {
  const { employeeId, date, reason } = input;
  return payTransaction(async (tx) => {
    const ctx = await loadPay({ from: date, to: date }, tx);
    const before = ctx.decision(employeeId, date);
    if (!before) throw new ApiError("notFound");
    checkOpen(ctx, actor, ctx.sectionOf(employeeId, date), date, reason);
    if (before.kind === "AMOUNT" && !mayManage(actor)) throw new ApiError("forbidden");
    await tx.payDecision.delete({ where: { id: before.id } });
    await audit(tx, actor, {
      action: "delete", entity: "payDecision", entityId: employeeId, label: personLabel(ctx, employeeId, date), reason,
      before: { kind: before.kind, cents: before.cents },
    });
  });
}

/** Puts an employee in another section for one day. */
export function moveEmployee(actor: PayActor, input: z.output<typeof moveSchema>) {
  const { employeeId, date, reason } = input;
  return payTransaction(async (tx) => {
    const ctx = await loadPay({ from: date, to: date }, tx);
    const label = personLabel(ctx, employeeId, date);
    const own = ctx.book.at("section", employeeId, date);
    const from = ctx.sectionOf(employeeId, date);
    const to = input.sectionId ?? own;
    if (from === to) throw new ApiError("noChange", ["sectionId"]);
    if (to && !ctx.rulesOn(to, date, ctx.book)) throw new ApiError("invalid", ["sectionId"]);
    checkOpen(ctx, actor, from, date, reason);
    checkOpen(ctx, actor, to, date, reason);
    if (from && ctx.production(from, date).some((p) => p.workers.some((w) => w.employeeId === employeeId))) throw new ApiError("hasProduction");

    const where = { employeeId, date: toDbDate(date) };
    if (to === null || to === own) {
      await tx.paySectionMove.delete({ where: { employeeId_date: where } });
    } else {
      const values = { sectionId: to, reason, ...by(actor) };
      await tx.paySectionMove.upsert({ where: { employeeId_date: where }, create: { ...where, ...values }, update: values });
    }
    const name = (id: string | null) => ctx.sections.find((s) => s.id === id)?.name ?? "–";
    await audit(tx, actor, { action: "move", entity: "payMove", entityId: employeeId, label: `${label} · ${name(from)} → ${name(to)}`, reason });
  });
}

const DAY_ACTIONS = { APPROVE: "approve", LOCK: "lock", REOPEN: "reopen" } as const;

/** Draft → approved → locked. An approved day can go back to draft; a locked one cannot. All dates succeed or none do. */
export async function changeDays(actor: PayActor, input: z.output<typeof dayActionSchema>, now = new Date()) {
  const { action, sectionId, reason } = input;
  const dates = [...new Set(input.dates)].sort();
  if (action !== "APPROVE" && !mayManage(actor)) throw new ApiError("forbidden");
  if (dates.at(-1)! > colomboDate(now)) throw new ApiError("outOfRange");
  await preparePay(dates.at(-1)!, now);

  return payTransaction(async (tx) => {
    const ctx = await loadPay({ from: dates[0], to: dates.at(-1)! }, tx);
    for (const date of dates) {
      const row = ctx.storedDay(sectionId, date);
      const status = row?.status ?? "DRAFT";
      const where = { sectionId, date: toDbDate(date) };
      if (action === "APPROVE") {
        const day = ctx.current(sectionId, date);
        if (status !== "DRAFT") throw new ApiError("dayClosed");
        if (!day?.ready) throw new ApiError("notReady");
        const data = { status: "APPROVED" as const, result: day as unknown as Prisma.InputJsonObject, approvedAt: now, approvedBy: actor.name };
        await tx.payDay.upsert({ where: { sectionId_date: where }, create: { ...where, ...data }, update: data });
      } else {
        if (!row || status !== "APPROVED") throw new ApiError("dayClosed");
        if (action === "LOCK") {
          if (ctx.difference(sectionId, date)) throw new ApiError("hasDifference");
          if (ctx.unconfirmed(ctx.effective(sectionId, date)!).length) throw new ApiError("unconfirmed");
          await tx.payDay.update({ where: { id: row.id }, data: { status: "LOCKED", lockedAt: now, lockedBy: actor.name } });
        } else {
          // Accepted differences are already in the accounts, so this copy must stay.
          if (row.changes.some((c) => c.accepted && c.createdAt >= row.approvedAt!)) throw new ApiError("dayClosed");
          await tx.payDay.update({
            where: { id: row.id },
            data: { status: "DRAFT", result: Prisma.DbNull, approvedAt: null, approvedBy: null },
          });
        }
      }
      await audit(tx, actor, {
        action: DAY_ACTIONS[action], entity: "payDay", entityId: sectionId, label: onDay(ctx, sectionId, date), reason: reason ?? undefined,
      });
    }
  });
}

export const differenceToken = (d: Difference) => fingerprint([d.date, d.sectionId, d.people, d.blocked]);

/** The owner accepts or rejects a difference on an approved or locked day. The approved copy itself never changes. */
export async function answerDifference(actor: PayActor, input: z.output<typeof changeAnswerSchema>, now = new Date()) {
  const { sectionId, date, accept, reason } = input;
  await preparePay(date, now);
  return payTransaction(async (tx) => {
    const ctx = await loadPay({ from: date, to: date }, tx);
    const found = ctx.difference(sectionId, date);
    if (!found || differenceToken(found) !== input.token) throw new ApiError("stale");
    if (accept && found.blocked) throw new ApiError("notReady");
    const row = ctx.storedDay(sectionId, date)!;
    await tx.payDayChange.create({
      data: { payDayId: row.id, accepted: accept, result: found.current as unknown as Prisma.InputJsonObject, reason, createdAt: now, ...by(actor) },
    });
    if (accept) {
      const common = { date: toDbDate(colomboDate(now)), kind: "DAY_CHANGE" as const, sectionId, reason: `${date}: ${reason}`, ...by(actor) };
      for (const { employeeId, before, after } of found.people) {
        for (const component of ["base", "hours", "piece"] as const) {
          const cents = after[component] - before[component];
          if (cents) await tx.payEntry.create({ data: { ...common, employeeId, account: "PAY", component, cents } });
        }
        const cents = after.share - before.share;
        if (cents) await tx.payEntry.create({ data: { ...common, employeeId, account: "RUNNING", cents } });
      }
    }
    await audit(tx, actor, {
      action: accept ? "accept" : "reject", entity: "payChange", entityId: sectionId, label: onDay(ctx, sectionId, date), reason,
      after: { people: found.people.map((p) => ({ name: p.name, pay: payOf(p.after) - payOf(p.before), share: p.after.share - p.before.share })) },
    });
  });
}

async function createEntry(tx: Tx, actor: Actor, label: string, data: Omit<Prisma.PayEntryUncheckedCreateInput, "byUserId" | "byName">) {
  const entry = await tx.payEntry.create({ data: { ...data, ...by(actor) } });
  await audit(tx, actor, {
    action: "create", entity: "payEntry", entityId: entry.id, label, reason: entry.reason,
    after: { kind: entry.kind, cents: entry.cents, date: fromDbDate(entry.date) },
  });
  return { id: entry.id };
}

export function addEntry(actor: Actor, input: z.output<typeof entrySchema>, now = new Date()) {
  const { employeeId, kind, amount, date, reason } = input;
  return payTransaction(async (tx) => {
    if (date > colomboDate(now)) throw new ApiError("outOfRange", ["date"]);
    const { employeeNo, name } = await tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
    const cents = kind === "PLUS" ? amount : -amount;
    return createEntry(tx, actor, `${employeeNo} ${name}`, { employeeId, kind, cents, date: toDbDate(date), account: "PAY", reason });
  });
}

/** The balance a group brings from before this system: for the whole group, or person by person, but not both. */
export function addOpening(actor: Actor, input: z.output<typeof openingSchema>, now = new Date()) {
  const { sectionId, employeeId, amount, date, reason } = input;
  return payTransaction(async (tx) => {
    if (date > colomboDate(now)) throw new ApiError("outOfRange", ["date"]);
    const section = await tx.paySection.findUniqueOrThrow({ where: { id: sectionId } });
    const employee = employeeId ? await tx.employee.findUniqueOrThrow({ where: { id: employeeId } }) : null;
    const other = await tx.payEntry.findFirst({
      where: { sectionId, kind: "OPENING", reversesId: null, reversedBy: null, employeeId: employee ? null : { not: null } },
    });
    if (other) throw new ApiError("oneOpening", ["employeeId"]);
    const label = [section.name, employee && `${employee.employeeNo} ${employee.name}`].filter(Boolean).join(" · ");
    return createEntry(tx, actor, label, { sectionId, employeeId, kind: "OPENING", cents: amount, date: toDbDate(date), account: "RUNNING", reason });
  });
}

/** Undoes a typed entry with an opposite one; both stay visible. */
export function undoEntry(actor: Actor, id: string, { reason }: z.output<typeof undoSchema>) {
  return payTransaction(async (tx) => {
    const entry = await tx.payEntry.findUniqueOrThrow({ where: { id }, include: { employee: true, section: true, reversedBy: true } });
    if (entry.reversesId || entry.reversedBy || entry.kind === "SETTLEMENT" || entry.kind === "DAY_CHANGE") throw new ApiError("invalid");
    const label = [entry.section?.name, entry.employee && `${entry.employee.employeeNo} ${entry.employee.name}`].filter(Boolean).join(" · ");
    const { date, account, kind, employeeId, sectionId } = entry;
    return createEntry(tx, actor, label, { date, account, kind, employeeId, sectionId, cents: -entry.cents, reason, reversesId: id });
  });
}

/** What settling a period would move from each running account to pay, and what still stands in the way. */
export function settlementPlan(ctx: PayContext, sectionId: string, to: DateString) {
  const period = ctx.book.at("settlement", sectionId, to);
  const amounts = [...ctx.balances(sectionId, to).people].filter(([, cents]) => cents !== 0);
  const openDays = ctx.dates.filter((date) => {
    if (date > to || ctx.statusOf(sectionId, date) === "LOCKED") return false;
    const day = ctx.current(sectionId, date);
    return ctx.statusOf(sectionId, date) === "APPROVED" || (day !== null && !day.empty && day.rules.method === "GROUP");
  });
  const confirmed = ctx.confirmations.every((c) => c.topic !== "settlement" || c.confirmedAt);
  return { period, periodEnds: period !== null && isPeriodEnd(period, to), confirmed, openDays, amounts, token: fingerprint([to, amounts]) };
}

export async function settle(actor: Actor, input: z.output<typeof settleSchema>, now = new Date()) {
  const { sectionId, to } = input;
  await preparePay(to, now);
  return payTransaction(async (tx) => {
    if (to > colomboDate(now)) throw new ApiError("outOfRange", ["to"]);
    const ctx = await loadPay({ from: await payStart(tx), to }, tx);
    const plan = settlementPlan(ctx, sectionId, to);
    if (plan.period === null) throw new ApiError("notSet");
    if (!plan.periodEnds) throw new ApiError("outOfRange", ["to"]);
    if (!plan.confirmed) throw new ApiError("unconfirmed");
    if (plan.openDays.length) throw new ApiError("notLocked");
    if (plan.token !== input.token) throw new ApiError("stale");
    if (plan.amounts.length === 0) throw new ApiError("noChange");
    for (const [employeeId, cents] of plan.amounts) {
      const common = { employeeId, sectionId, kind: "SETTLEMENT" as const, date: toDbDate(to), reason: `→ ${to}`, ...by(actor) };
      await tx.payEntry.create({ data: { ...common, account: "RUNNING", cents: -cents } });
      await tx.payEntry.create({ data: { ...common, account: "PAY", cents } });
    }
    await audit(tx, actor, {
      action: "settle", entity: "payEntry", entityId: sectionId, label: onDay(ctx, sectionId, to),
      after: { amounts: plan.amounts.map(([employeeId, cents]) => ({ name: ctx.employees.find((e) => e.id === employeeId)?.name, cents })) },
    });
  });
}
