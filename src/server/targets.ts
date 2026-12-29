import type { z } from "zod";
import { fromDbDate, toDbDate } from "@/services/time";
import { ApiError } from "./api-error";
import { audit, type Actor } from "./audit";
import { db, type Tx } from "./db";
import type { targetSchema } from "./schemas";

type TargetInput = z.output<typeof targetSchema>;

const withNames = { employee: true, product: true } as const;

async function describe(tx: Tx, id: string) {
  const row = await tx.dailyTarget.findUniqueOrThrow({ where: { id }, include: withNames });
  const date = fromDbDate(row.date);
  return {
    label: `${row.employee.employeeNo} ${row.employee.name} · ${row.product.name} · ${date}`,
    values: { date, product: row.product.name, target: row.targetQty.toNumber(), completed: row.completedQty.toNumber() },
  };
}

async function checkEmployed(tx: Tx, input: TargetInput) {
  const day = toDbDate(input.date);
  const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee) throw new ApiError("notFound");
  if (employee.joinDate > day || (employee.inactiveSince && employee.inactiveSince < day)) {
    throw new ApiError("outOfRange", ["date"]);
  }
}

export function createTarget(actor: Actor, input: TargetInput) {
  return db.$transaction(async (tx) => {
    await checkEmployed(tx, input);
    const { id } = await tx.dailyTarget.create({ data: { ...input, date: toDbDate(input.date) } });
    const { label, values } = await describe(tx, id);
    await audit(tx, actor, { action: "create", entity: "target", entityId: id, label, after: values });
    return { id };
  });
}

export function updateTarget(actor: Actor, id: string, input: TargetInput) {
  return db.$transaction(async (tx) => {
    const before = await describe(tx, id);
    await checkEmployed(tx, input);
    await tx.dailyTarget.update({ where: { id }, data: { ...input, date: toDbDate(input.date) } });
    const { label, values } = await describe(tx, id);
    await audit(tx, actor, { action: "update", entity: "target", entityId: id, label, before: before.values, after: values });
  });
}

export function deleteTarget(actor: Actor, id: string) {
  return db.$transaction(async (tx) => {
    const { label, values } = await describe(tx, id);
    await tx.dailyTarget.delete({ where: { id } });
    await audit(tx, actor, { action: "delete", entity: "target", entityId: id, label, before: values });
  });
}
