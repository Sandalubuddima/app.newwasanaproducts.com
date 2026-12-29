/** Throws unless every sign says this is a developer's own machine. */
export function assertDemoAllowed(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === "production") throw new Error("Demo data is blocked: NODE_ENV is production.");
  const local = ["localhost", "127.0.0.1", "[::1]"];
  for (const name of ["DATABASE_URL", "BETTER_AUTH_URL"]) {
    const value = env[name];
    if (!value || !URL.canParse(value) || !local.includes(new URL(value).hostname)) {
      throw new Error(`Demo data is blocked: ${name} must point to localhost.`);
    }
  }
}
