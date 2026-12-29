export const LEASE_SECONDS = 120;
export const MAX_JOBS = 20;
export const MAX_ATTEMPTS = 5;

/** Minutes to wait after the 1st, 2nd, 3rd and 4th failed try. */
const RETRY_MINUTES = [0.5, 2, 10, 30];

/** Trying again cannot help until a person changes something, so these stop at once. */
const NEEDS_A_PERSON = new Set(["conflict", "not_supported", "name_too_long", "not_on_machine"]);

/** When to try again after `attempts` failed tries, or null to give up. */
export function retryAt(attempts: number, errorCode: string, now: Date): Date | null {
  if (attempts >= MAX_ATTEMPTS || NEEDS_A_PERSON.has(errorCode)) return null;
  return new Date(now.getTime() + RETRY_MINUTES[attempts - 1] * 60_000);
}

export type JobState = "WAITING" | "SENDING" | "ON_DEVICE" | "REMOVED" | "FAILED";

type JobInfo = {
  type: "UPSERT_USER" | "DELETE_USER";
  status: "PENDING" | "SENDING" | "DONE" | "FAILED" | "REPLACED";
  leaseUntil: Date | null;
};

/** What to show for the newest job of a user. */
export function jobState(job: JobInfo, now: Date): JobState {
  if (job.status === "DONE") return job.type === "UPSERT_USER" ? "ON_DEVICE" : "REMOVED";
  if (job.status === "FAILED") return "FAILED";
  if (job.status === "SENDING" && job.leaseUntil && job.leaseUntil > now) return "SENDING";
  return "WAITING";
}
