import { createHash } from "node:crypto";
import type { z } from "zod";
import { compareDays, payOf, raise } from "@/services/pay";
import { definition, parseValue, type ValueKey } from "@/services/pay-values";
import { addDays, colomboDate, toDbDate, type DateString } from "@/services/time";
import { ApiError } from "./api-error";
import { audit, type Actor } from "./audit";
import { db, type Tx } from "./db";
import { loadPay, payStart, payTransaction, preparePay, type PayContext } from "./pay-load";
import type { confirmSchema, itemSchema, newItemSchema, newSectionSchema, payValueSchema, sectionSchema } from "./pay-schemas";

type ValueInput = z.output<typeof payValueSchema>;
type Change = { key: ValueKey; subjectId: string | null; value: string | null; startDate: DateString };

/** A short code for "exactly what was on the screen". */
export const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

const FARTHEST_START_DAYS = 2 * 366;

function subjectOf(ctx: PayContext, key: ValueKey, subjectId: string | null) {
  const { scope } = definition(key);
  if (scope === "company") return subjectId === null ? { name: null, nameSi: null, column: {} } : null;
  if (scope === "section") {
    const section = ctx.sections.find((s) => s.id === subjectId);
    return section ? { name: section.name, nameSi: section.nameSi, column: { sectionId: section.id } } : null;
  }
  if (scope === "item") {
    const item = ctx.sections.flatMap((s) => s.items).find((i) => i.id === subjectId);
    return item ? { name: item.name, nameSi: item.nameSi, column: { itemId: item.id } } : null;
  }
  const employee = ctx.employees.find((e) => e.id === subjectId);
  return employee ? { name: `${employee.employeeNo} ${employee.name}`, nameSi: null, column: { employeeId: employee.id } } : null;
}

function toChanges(ctx: PayContext, input: ValueInput): Change[] {
  const { startDate } = input;
  if ("raise" in input) {
    const by = input.raise === "AMOUNT" ? { cents: input.by } : { basisPoints: input.by };
    return input.employeeIds.flatMap((subjectId) => {
      const basic = ctx.book.number("basic", subjectId, startDate);
      // Nothing to raise when the basic is not set; the preview shows only real changes.
      return basic === null ? [] : [{ key: "basic" as const, subjectId, value: String(raise(basic, by)), startDate }];
    });
  }
  const value = parseValue(input.key, input.value);
  if (value === undefined) throw new ApiError("invalid", ["value"]);
  if (input.key === "section" && value !== null && !ctx.sections.some((s) => s.id === value)) throw new ApiError("invalid", ["value"]);
  return [{ key: input.key, subjectId: input.subjectId, value, startDate }];
}

/** What a change does: old and new values, and every day up to today whose amounts would be different. */
async function plan(client: Tx, input: ValueInput, now: Date) {
  const today = colomboDate(now);
  if (input.startDate > addDays(today, FARTHEST_START_DAYS)) throw new ApiError("outOfRange", ["startDate"]);
  const from = [input.startDate, await payStart(client)].sort()[1];
  const ctx = await loadPay({ from, to: today }, client);
  const changes = toChanges(ctx, input);

  const rows = changes.map((change) => {
    const subject = subjectOf(ctx, change.key, change.subjectId);
    if (!subject) throw new ApiError("notFound");
    return {
      ...change,
      ...subject,
      oldValue: ctx.book.at(change.key, change.subjectId, change.startDate),
      /** A change planned earlier that takes over again from this date */
      until: ctx.book.next(change.key, change.subjectId, change.startDate)?.startDate ?? null,
    };
  });
  if (!rows.some((r) => r.value !== r.oldValue)) throw new ApiError("noChange", ["value", "by"]);

  const book = ctx.book.with(changes);
  const days = ctx.dates.flatMap((date) =>
    ctx.sections.flatMap((section) => {
      const old = ctx.current(section.id, date);
      const next = ctx.current(section.id, date, book);
      if (compareDays(old, next).length === 0) return [];
      const status = ctx.statusOf(section.id, date);
      const people = compareDays(ctx.effective(section.id, date), next).map((p) => ({
        employeeId: p.employeeId,
        name: p.name,
        payBefore: payOf(p.before),
        payAfter: payOf(p.after),
        shareBefore: p.before.share,
        shareAfter: p.after.share,
      }));
      return [{ date, sectionId: section.id, name: section.name, nameSi: section.nameSi, status, people }];
    }),
  );
  return { past: input.startDate < today, rows, days, token: fingerprint([rows, days]) };
}

export type Preview = {
  past: boolean;
  token: string;
  rows: { key: ValueKey; name: string | null; nameSi: string | null; oldValue: string | null; value: string | null; startDate: string; until: string | null }[];
  days: Awaited<ReturnType<typeof plan>>["days"];
};

export async function previewValues(input: ValueInput, now = new Date()): Promise<Preview> {
  await preparePay(colomboDate(now), now);
  const { past, rows, days, token } = await plan(db, input, now);
  return {
    past,
    days,
    token,
    rows: rows.map(({ key, name, nameSi, oldValue, value, startDate, until }) => ({ key, name, nameSi, oldValue, value, startDate, until })),
  };
}

/** Adds new rows to the history. A past start date or a raise is saved only with the token of the preview that was shown. */
export async function saveValues(actor: Actor, input: ValueInput, now = new Date()) {
  await preparePay(colomboDate(now), now);
  return payTransaction(async (tx) => {
    const { past, rows, token } = await plan(tx, input, now);
    if ((past || "raise" in input) && input.token !== token) throw new ApiError("needsConfirm");
    for (const row of rows) {
      await tx.payValue.create({
        data: {
          key: row.key,
          ...row.column,
          value: row.value,
          oldValue: row.oldValue,
          startDate: toDbDate(row.startDate),
          note: input.note,
          byUserId: actor.id,
          byName: actor.name,
        },
      });
      await audit(tx, actor, {
        action: "update",
        entity: "payValue",
        entityId: row.subjectId ?? row.key,
        label: row.name ?? "",
        reason: input.note ?? undefined,
        before: { key: row.key, value: row.oldValue },
        after: { key: row.key, value: row.value, startDate: row.startDate },
      });
    }
    return { saved: rows.length };
  });
}

export function createSection(actor: Actor, input: z.output<typeof newSectionSchema>) {
  return payTransaction(async (tx) => {
    const { name, nameSi, method, startDate } = input;
    const section = await tx.paySection.create({ data: { name, nameSi } });
    await tx.payValue.create({
      data: { key: "method", sectionId: section.id, value: method, startDate: toDbDate(startDate), byUserId: actor.id, byName: actor.name },
    });
    await audit(tx, actor, { action: "create", entity: "paySection", entityId: section.id, label: name, after: input });
    return { id: section.id };
  });
}

export function renameSection(actor: Actor, id: string, input: z.output<typeof sectionSchema>) {
  return payTransaction(async (tx) => {
    const before = await tx.paySection.findUniqueOrThrow({ where: { id } });
    const after = await tx.paySection.update({ where: { id }, data: input });
    await audit(tx, actor, { action: "update", entity: "paySection", entityId: id, label: `${before.name} → ${after.name}`, before, after });
  });
}

export function createItem(actor: Actor, input: z.output<typeof newItemSchema>) {
  return payTransaction(async (tx) => {
    const item = await tx.payItem.create({ data: input });
    await audit(tx, actor, { action: "create", entity: "payItem", entityId: item.id, label: item.name, after: item });
    return { id: item.id };
  });
}

export function renameItem(actor: Actor, id: string, input: z.output<typeof itemSchema>) {
  return payTransaction(async (tx) => {
    const before = await tx.payItem.findUniqueOrThrow({ where: { id } });
    const after = await tx.payItem.update({ where: { id }, data: input });
    await audit(tx, actor, { action: "update", entity: "payItem", entityId: id, label: `${before.name} → ${after.name}`, before, after });
  });
}

type Confirmation = PayContext["confirmations"][number];

/** Whether there is a value to confirm at all. */
export function hasValue(ctx: Pick<PayContext, "sections" | "book">, c: Pick<Confirmation, "topic" | "itemId">): boolean {
  const { book } = ctx;
  const everySection = (key: "split" | "settlement" | "partHour", method: string) => {
    const using = ctx.sections.filter((s) => book.last("method", s.id) === method && book.last("active", s.id) !== "0");
    return using.length > 0 && using.every((s) => book.last(key, s.id) !== null);
  };
  switch (c.topic) {
    case "split":
    case "settlement":
      return everySection(c.topic, "GROUP");
    case "partHour":
      return everySection(c.topic, "HOURS");
    case "halfDay":
    case "late":
      return book.last(c.topic, null) !== null;
    case "meaning":
      return book.last("meaning", c.itemId) !== null;
    default:
      return false;
  }
}

export function confirmSetting(actor: Actor, { id }: z.output<typeof confirmSchema>, now = new Date()) {
  return payTransaction(async (tx) => {
    const today = colomboDate(now);
    const ctx = await loadPay({ from: today, to: today }, tx);
    const row = ctx.confirmations.find((c) => c.id === id);
    if (!row) throw new ApiError("notFound");
    if (row.confirmedAt) return;
    if (!hasValue(ctx, row)) throw new ApiError("notSet");
    await tx.payConfirmation.update({ where: { id }, data: { confirmedAt: now, byUserId: actor.id, byName: actor.name } });
    await audit(tx, actor, { action: "confirm", entity: "payConfirmation", entityId: id, label: "", after: { topic: row.topic } });
  });
}
