import { deviceError, deviceRoute } from "@/server/device-api";
import { leaseJobs } from "@/server/device-jobs";
import { LEASE_SECONDS } from "@/services/device-jobs";

const MACHINE = { online: "ONLINE", offline: "OFFLINE", login_failed: "LOGIN_FAILED" } as const;

export const dynamic = "force-dynamic";

export const GET = deviceRoute(async (device, _body, { request }) => {
  const machine = new URL(request.url).searchParams.get("machine") ?? "online";
  // The Pi's read-only check: proves the key, takes no jobs and changes no status.
  if (machine === "check") return Response.json({ lease_seconds: LEASE_SECONDS, jobs: [] }, { headers: { "Cache-Control": "no-store" } });
  if (!Object.hasOwn(MACHINE, machine)) return deviceError(400, "invalid_machine");
  const jobs = await leaseJobs(device.id, MACHINE[machine as keyof typeof MACHINE]);
  return Response.json({ lease_seconds: LEASE_SECONDS, jobs }, { headers: { "Cache-Control": "no-store" } });
});
