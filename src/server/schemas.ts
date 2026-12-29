import { z } from "zod";
import { addDays, clockToMinute, DAY_MINUTES, isDateString } from "@/services/time";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z.string().trim().max(max).nullish().transform((v) => v || null);
const date = z.string().refine(isDateString);
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/).refine((v) => isDateString(v.slice(0, 10)));
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).transform(clockToMinute);
const reason = z.string().trim().min(3).max(500);
const id = z.string().min(1).max(64);
/** Letters, digits, - and _ only, so a person's name cannot be sent as an ID. */
export const deviceUserId = z.string().trim().regex(/^[A-Za-z0-9_-]{1,32}$/);

export const employeeSchema = z.object({
  employeeNo: text(30),
  /** Owner only: a user who already exists on the machine. Normally the ID is generated. */
  linkDeviceUserId: z.union([z.literal("").transform(() => null), deviceUserId]).nullish(),
  name: text(120),
  // Old NIC: 9 digits + V/X. New NIC: 12 digits.
  nic: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(\d{9}[VX]|\d{12})?$/)
    .nullish()
    .transform((v) => v || null),
  phone: z.string().trim().regex(/^(\+?[\d ]{9,15})?$/).nullish().transform((v) => v || null),
  job: optionalText(80),
  joinDate: date,
  shiftId: id,
  /** When the shift changes: the first day that uses the new one. */
  shiftFrom: date.nullish(),
});

export const shiftSchema = z
  .object({
    name: text(60),
    startMinute: clock,
    endMinute: clock,
    breakMinutes: z.number().int().min(0).max(480),
    graceMinutes: z.number().int().min(0).max(240),
    workingDays: z.array(z.number().int().min(0).max(6)).min(1).transform((d) => [...new Set(d)].sort()),
  })
  .refine((s) => s.startMinute !== s.endMinute, { path: ["endMinute"] })
  .refine(
    (s) => s.breakMinutes < (s.endMinute - s.startMinute + DAY_MINUTES) % DAY_MINUTES || s.startMinute === s.endMinute,
    { path: ["breakMinutes"] },
  );

export const holidaySchema = z.object({ date, name: text(100) });

export const correctionSchema = z
  .object({ employeeId: id, date, inAt: localDateTime, outAt: localDateTime.nullable(), reason })
  .refine((c) => c.outAt === null || c.outAt > c.inAt, { path: ["outAt"] })
  .refine((c) => c.inAt.slice(0, 10) >= addDays(c.date, -1) && c.inAt.slice(0, 10) <= addDays(c.date, 1), {
    path: ["inAt"],
  })
  .refine((c) => c.outAt === null || c.outAt.slice(0, 10) <= addDays(c.date, 1), { path: ["outAt"] });

export const removeCorrectionSchema = z.object({ employeeId: id, date, reason });

export const recalculateSchema = z.object({ from: date, to: date, employeeId: id.nullish() }).refine((r) => r.from <= r.to, { path: ["to"] });

export const productSchema = z.object({ name: text(80), unit: text(20), active: z.boolean() });

const quantity = z.number().min(0).max(9_999_999).multipleOf(0.01);
export const targetSchema = z.object({
  employeeId: id,
  productId: id,
  date,
  targetQty: quantity.refine((v) => v > 0),
  completedQty: quantity,
});

const role = z.enum(["OWNER", "MANAGER", "ACCOUNTANT"]);
export const newUserSchema = z.object({
  name: text(80),
  email: z.email().max(200).toLowerCase(),
  role,
  password: z.string().min(10).max(128),
});
export const userSchema = z.object({
  name: text(80),
  role,
  active: z.boolean(),
  /** Empty = keep the current password */
  password: z.union([z.literal(""), z.string().min(10).max(128)]).nullish(),
});

export const newDeviceSchema = z.object({ name: text(60), serial: text(60) });
export const deviceSchema = z.object({ name: text(60), active: z.boolean() });

export const linkSchema = z.object({ deviceUserId, employeeId: id });
export const unlinkSchema = z.object({ deviceUserId });
export const reviewSchema = z.object({ punchIds: z.array(id).min(1).max(500), accepted: z.boolean() });

export const activeSchema = z.object({ active: z.boolean() });
