import { z } from "zod";
import { METHODS, parseMoney, VALUE_KEYS } from "@/services/pay-values";
import { isDateString } from "@/services/time";

const id = z.string().min(1).max(64);
const date = z.string().refine(isDateString);
const name = z.string().trim().min(1).max(60);
const optional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const reason = z.string().trim().min(3).max(500);
const token = z.string().max(64).nullish().transform((v) => v || null);
/** Typed as rupees, kept as whole cents. */
const money = z.string().transform((v, ctx) => {
  const cents = parseMoney(v);
  if (!cents) ctx.addIssue({ code: "custom", message: "money" });
  return cents ?? 0;
});
const signedMoney = z.string().trim().transform((v, ctx) => {
  const minus = /^[-−]/.test(v);
  const cents = parseMoney(minus ? v.slice(1) : v);
  if (!cents) ctx.addIssue({ code: "custom", message: "money" });
  return (cents ?? 0) * (minus ? -1 : 1);
});
const quantity = z.number().min(0).max(99_999.99).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6);

/** Either one setting, or a raise for several employees. `token` confirms a preview. */
export const payValueSchema = z.union([
  z.object({
    key: z.enum(VALUE_KEYS),
    subjectId: id.nullish().transform((v) => v ?? null),
    value: z.string().max(200).nullable(),
    startDate: date,
    note: optional(300),
    token,
  }),
  z.object({
    raise: z.enum(["AMOUNT", "PERCENT"]),
    by: money,
    employeeIds: z.array(id).min(1).max(1000).transform((v) => [...new Set(v)]),
    startDate: date,
    note: optional(300),
    token,
  }),
]);

export const newSectionSchema = z.object({ name, nameSi: optional(60), method: z.enum(METHODS), startDate: date });
export const sectionSchema = z.object({ name, nameSi: optional(60) });
export const newItemSchema = z.object({ sectionId: id, name, nameSi: optional(60), unit: optional(20) });
export const itemSchema = z.object({ name, nameSi: optional(60), unit: optional(20) });
export const confirmSchema = z.object({ id });

export const productionSchema = z.object({
  sectionId: id,
  date,
  version: z.number().int().min(0),
  lines: z
    .array(z.object({ itemId: id, quantity, employeeIds: z.array(id).max(200).transform((v) => [...new Set(v)]) }))
    .max(1000),
  reason: optional(500),
});

export const decisionSchema = z
  .object({ employeeId: id, date, kind: z.enum(["FULL", "HALF", "NONE", "AMOUNT"]), amount: money.nullish(), reason })
  .refine((d) => (d.kind === "AMOUNT") === Boolean(d.amount), { path: ["amount"] });
export const removeDecisionSchema = z.object({ employeeId: id, date, reason });
/** sectionId null = back to their own section */
export const moveSchema = z.object({ employeeId: id, date, sectionId: id.nullable(), reason });

export const dayActionSchema = z
  .object({ action: z.enum(["APPROVE", "LOCK", "REOPEN"]), sectionId: id, dates: z.array(date).min(1).max(62), reason: optional(500) })
  .refine((d) => d.action !== "REOPEN" || (d.reason?.length ?? 0) >= 3, { path: ["reason"] });
export const changeAnswerSchema = z.object({ sectionId: id, date, accept: z.boolean(), reason, token: z.string().max(64) });

export const entrySchema = z.object({ employeeId: id, kind: z.enum(["ADVANCE", "PLUS", "MINUS"]), amount: money, date, reason });
export const openingSchema = z.object({
  sectionId: id,
  employeeId: optional(64),
  amount: signedMoney,
  date,
  reason,
});
export const undoSchema = z.object({ reason });
export const settleSchema = z.object({ sectionId: id, to: date, token: z.string().max(64) });
