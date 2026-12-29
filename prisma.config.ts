import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // `prisma generate` runs on install, before any .env exists, so do not throw here.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
