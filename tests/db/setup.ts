import { testDatabaseUrl } from "./test-database";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.BETTER_AUTH_SECRET = "only-for-tests-0123456789-abcdefghijkl";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
