import { hashPassword } from "better-auth/crypto";
import type { Role } from "@/services/permissions";
import type { Tx } from "./db";

/** Public sign-up is off, so logins are created here: by the owner, or by the first-owner seed. */
export async function createUser(tx: Tx, input: { name: string; email: string; role: Role; password: string }) {
  const { password, ...data } = input;
  const user = await tx.user.create({ data: { ...data, emailVerified: true } });
  await tx.account.create({
    data: { userId: user.id, accountId: user.id, providerId: "credential", password: await hashPassword(password) },
  });
  return user;
}

export async function setPassword(tx: Tx, userId: string, password: string) {
  await tx.account.updateMany({
    where: { userId, providerId: "credential" },
    data: { password: await hashPassword(password) },
  });
}
