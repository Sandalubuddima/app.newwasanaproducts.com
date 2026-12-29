import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "./db";

export type Actor = { id: string; name: string };

type Entry = {
  action: "create" | "update" | "delete" | "correct" | "uncorrect" | "recalculate" | "create_key" | "revoke_key" | "link" | "unlink" | "accept" | "ignore" | "resend";
  entity: "employee" | "shift" | "holiday" | "attendance" | "product" | "target" | "user" | "device" | "punch";
  entityId: string;
  label: string;
  reason?: string;
  before?: object | null;
  after?: object | null;
};

const toJson = (value: object | null | undefined) =>
  value ? (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject) : undefined;

/** Call inside the same transaction as the change, so neither can exist without the other. */
export async function audit(tx: Tx, actor: Actor, entry: Entry): Promise<void> {
  await tx.auditLog.create({
    data: {
      ...entry,
      before: toJson(entry.before),
      after: toJson(entry.after),
      actorId: actor.id,
      actorName: actor.name,
    },
  });
}
