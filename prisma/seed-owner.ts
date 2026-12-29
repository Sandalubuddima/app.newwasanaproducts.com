/** Creates the first owner from OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD. Never changes an existing login. */
import "dotenv/config";
import { db } from "../src/server/db";
import { newUserSchema } from "../src/server/schemas";
import { createUser } from "../src/server/users";

async function main() {
  const parsed = newUserSchema.safeParse({
    name: process.env.OWNER_NAME,
    email: process.env.OWNER_EMAIL,
    password: process.env.OWNER_PASSWORD,
    role: "OWNER",
  });
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => `OWNER_${String(i.path[0]).toUpperCase()}`))];
    throw new Error(`Set valid values in .env for: ${names.join(", ")} (password: at least 10 characters).`);
  }
  const existing = await db.user.findFirst({ where: { role: "OWNER" } });
  if (existing) {
    console.log("An owner already exists. Nothing was changed.");
    return;
  }
  await db.$transaction((tx) => createUser(tx, parsed.data));
  console.log("Owner created. You can sign in now. Remove OWNER_PASSWORD from .env.");
}

main()
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
