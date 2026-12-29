import type { DeviceJob, DeviceJobType, Employee, MachineState } from "@/generated/prisma/client";
import { flagPunchTime } from "@/services/devices";
import { jobState, LEASE_SECONDS, MAX_JOBS, retryAt, type JobState } from "@/services/device-jobs";
import type { PunchInput } from "./attendance";
import { db, type Tx } from "./db";

/** Every change to the queue takes this lock, so saving, leasing and results cannot cross. */
const lockQueue = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(74202)`;

type EmployeeKeys = Pick<Employee, "id" | "name" | "deviceUserId" | "active">;

/** The next number from the sequence that nobody has ever used, here or on a machine. */
export async function newDeviceUserId(tx: Tx): Promise<string> {
  for (;;) {
    const [{ id }] = await tx.$queryRaw<{ id: string }[]>`SELECT nextval('device_user_id_seq')::text AS id`;
    const used =
      (await tx.employee.findUnique({ where: { deviceUserId: id }, select: { id: true } })) ??
      (await tx.deviceUserLink.findUnique({ where: { deviceUserId: id } })) ??
      (await tx.punchEvent.findFirst({ where: { deviceUserId: id }, select: { id: true } })) ??
      (await tx.deviceJob.findFirst({ where: { deviceUserId: id }, select: { id: true } }));
    if (!used) return id;
  }
}

/** Adds a job and drops the one still waiting for the same user, so old data is never sent later. */
async function enqueue(
  tx: Tx,
  job: { deviceId: string; employeeId: string; deviceUserId: string; type: DeviceJobType; name: string },
): Promise<void> {
  await tx.deviceJob.updateMany({
    where: { deviceId: job.deviceId, deviceUserId: job.deviceUserId, status: "PENDING" },
    data: { status: "REPLACED", finishedAt: new Date() },
  });
  await tx.deviceJob.create({ data: job });
}

const newestJob = (tx: Tx, deviceId: string, deviceUserId: string) =>
  tx.deviceJob.findFirst({ where: { deviceId, deviceUserId }, orderBy: { seq: "desc" } });

/**
 * Queues whatever brings each machine in line with the employee. Skips a machine that already
 * has, or is about to get, exactly this; `force` sends it anyway (Retry, Check again).
 */
export async function queueEmployee(
  tx: Tx,
  employee: EmployeeKeys,
  options: { force?: boolean; deviceId?: string } = {},
): Promise<void> {
  await lockQueue(tx);
  const devices = await tx.device.findMany({ where: { active: true, id: options.deviceId } });
  const type: DeviceJobType = employee.active ? "UPSERT_USER" : "DELETE_USER";
  for (const device of devices) {
    const ids = [employee.deviceUserId];
    if (!employee.active) {
      // Someone enrolled more than once must not be able to punch with the other number.
      const links = await tx.deviceUserLink.findMany({ where: { employeeId: employee.id } });
      ids.push(...links.map((l) => l.deviceUserId));
    }
    for (const deviceUserId of ids) {
      const newest = await newestJob(tx, device.id, deviceUserId);
      const same = newest?.type === type && newest.name === employee.name && newest.status !== "FAILED";
      if (same && !options.force) continue;
      await enqueue(tx, { deviceId: device.id, employeeId: employee.id, deviceUserId, type, name: employee.name });
    }
  }
}

/** Whether a machine refused this ID because someone else has it there. */
export async function belongsToSomeoneElse(tx: Tx, deviceUserId: string): Promise<boolean> {
  const jobs = await tx.deviceJob.findMany({
    where: { deviceUserId },
    orderBy: { seq: "desc" },
    distinct: ["deviceId"],
    select: { errorCode: true },
  });
  return jobs.some((job) => job.errorCode === "conflict");
}

/** After the owner links another ID: takes the user we had created for the old ID off the machines. */
export async function queueOldIdRemoval(tx: Tx, employee: EmployeeKeys, oldDeviceUserId: string): Promise<void> {
  await lockQueue(tx);
  for (const device of await tx.device.findMany({ where: { active: true } })) {
    const newest = await newestJob(tx, device.id, oldDeviceUserId);
    if (newest?.type !== "UPSERT_USER" || newest.errorCode === "conflict") continue;
    await enqueue(tx, {
      deviceId: device.id,
      employeeId: employee.id,
      deviceUserId: oldDeviceUserId,
      type: "DELETE_USER",
      name: employee.name,
    });
  }
}

/** Retry button: queues the employee again, and any failed removal of an older ID. */
export async function resendEmployee(tx: Tx, employeeId: string): Promise<Employee> {
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
  await queueEmployee(tx, employee, { force: true });
  const others = await tx.deviceJob.findMany({
    where: { employeeId, deviceUserId: { not: employee.deviceUserId }, device: { active: true } },
    orderBy: { seq: "desc" },
    distinct: ["deviceId", "deviceUserId"],
  });
  for (const { deviceId, deviceUserId, type, name, status } of others) {
    if (status === "FAILED" && type === "DELETE_USER") {
      await enqueue(tx, { deviceId, employeeId, deviceUserId, type, name });
    }
  }
  return employee;
}

/** Hands waiting jobs to the Pi for two minutes. Jobs it did not finish in time are handed out again. */
export async function leaseJobs(deviceId: string, machineState: MachineState, now = new Date()) {
  return db.$transaction(async (tx) => {
    await lockQueue(tx);
    await tx.device.update({ where: { id: deviceId }, data: { machineState } });

    const expired = await tx.deviceJob.findMany({ where: { deviceId, status: "SENDING", leaseUntil: { lte: now } } });
    for (const job of expired) {
      const newest = await newestJob(tx, deviceId, job.deviceUserId);
      const status = newest!.id === job.id ? "PENDING" : "REPLACED";
      await tx.deviceJob.update({ where: { id: job.id }, data: { status, leaseUntil: null } });
    }
    // Without the machine every try would fail, so leave the jobs waiting and keep their tries.
    if (machineState !== "ONLINE") return [];

    const busy = await tx.deviceJob.findMany({ where: { deviceId, status: "SENDING" }, select: { deviceUserId: true } });
    const jobs = await tx.deviceJob.findMany({
      where: {
        deviceId,
        status: "PENDING",
        nextAttemptAt: { lte: now },
        deviceUserId: { notIn: busy.map((b) => b.deviceUserId) },
      },
      include: { employee: { select: { deviceUserId: true, deviceIdLinked: true } } },
      orderBy: { seq: "asc" },
      take: MAX_JOBS,
    });
    await tx.deviceJob.updateMany({
      where: { id: { in: jobs.map((j) => j.id) } },
      data: { status: "SENDING", sentAt: now, leaseUntil: new Date(now.getTime() + LEASE_SECONDS * 1000) },
    });

    return Promise.all(
      jobs.map(async (job) => {
        const lastDone = await tx.deviceJob.findFirst({
          where: { deviceId, deviceUserId: job.deviceUserId, status: "DONE" },
          orderBy: { seq: "desc" },
          select: { type: true },
        });
        const link = await tx.deviceUserLink.findUnique({ where: { deviceUserId: job.deviceUserId } });
        const removed = await tx.deviceJob.findFirst({
          where: { deviceId, deviceUserId: job.deviceUserId, status: "DONE", type: "DELETE_USER" },
          select: { id: true },
        });
        // A person chose this existing machine user. Once removed, it is like any other ID.
        const linked =
          (link !== null && !link.automatic) ||
          (job.employee.deviceIdLinked && job.employee.deviceUserId === job.deviceUserId && !removed);
        return {
          id: job.id,
          attempt: job.attempts + 1,
          type: job.type === "UPSERT_USER" ? ("upsert_user" as const) : ("delete_user" as const),
          device_user_id: job.deviceUserId,
          name: job.name,
          // Whether an earlier job put this user on the machine, so a different name there is our own old one.
          created_by_us: !linked && lastDone?.type === "UPSERT_USER",
          linked,
        };
      }),
    );
  });
}

export type JobResult = {
  attempt: number;
  success: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  fingerprintCount: number | null;
};

/** Records the outcome of one try. Returns null when the job is not this device's. */
export async function recordJobResult(deviceId: string, jobId: string, result: JobResult, now = new Date()) {
  return db.$transaction(async (tx) => {
    await lockQueue(tx);
    const job = await tx.deviceJob.findFirst({ where: { id: jobId, deviceId } });
    if (!job) return null;
    const ignored = (status: DeviceJob["status"]) => ({ recorded: false, status });
    if (job.status === "DONE" || job.status === "FAILED" || result.attempt <= job.attempts) return ignored(job.status);

    if (!result.success) {
      if (job.status === "REPLACED") return ignored(job.status);
      const errorCode = result.errorCode ?? "unknown";
      const newest = await newestJob(tx, deviceId, job.deviceUserId);
      const next = retryAt(result.attempt, errorCode, now);
      const status = newest!.id !== job.id ? "REPLACED" : next ? "PENDING" : "FAILED";
      await tx.deviceJob.update({
        where: { id: job.id },
        data: {
          status,
          attempts: result.attempt,
          nextAttemptAt: next ?? now,
          leaseUntil: null,
          errorCode,
          errorMessage: result.errorMessage,
          finishedAt: status === "PENDING" ? null : now,
        },
      });
      return { recorded: true, status };
    }

    // Also when REPLACED: the machine really was changed, and the next job needs to know that.
    await tx.deviceJob.update({
      where: { id: job.id },
      data: { status: "DONE", attempts: result.attempt, leaseUntil: null, errorCode: null, errorMessage: null, finishedAt: now },
    });
    const key = { deviceId, deviceUserId: job.deviceUserId };
    if (job.type === "DELETE_USER") {
      await setFingerprint(tx, key, null, now);
    } else if (result.fingerprintCount !== null) {
      await setFingerprint(tx, key, result.fingerprintCount > 0, now);
    }
    return { recorded: true, status: "DONE" as const };
  });
}

const setFingerprint = (
  tx: Tx,
  key: { deviceId: string; deviceUserId: string },
  fingerprint: boolean | null,
  checkedAt: Date,
) =>
  tx.deviceUser.upsert({
    where: { deviceId_deviceUserId: key },
    create: { ...key, fingerprint, checkedAt },
    update: { fingerprint, checkedAt },
  });

/** Punches made with a finger, newer than what we knew, prove that the fingerprint is there. */
export async function noteFingerprints(deviceId: string, punches: PunchInput[], now = new Date()): Promise<void> {
  const latest = new Map<string, Date>();
  for (const { deviceUserId, punchedAt } of punches) {
    if (flagPunchTime(punchedAt, now)) continue;
    const known = latest.get(deviceUserId);
    if (!known || punchedAt > known) latest.set(deviceUserId, punchedAt);
  }
  if (latest.size === 0) return;
  await db.$transaction(async (tx) => {
    await lockQueue(tx);
    const stored = await tx.deviceUser.findMany({ where: { deviceId, deviceUserId: { in: [...latest.keys()] } } });
    const byId = new Map(stored.map((s) => [s.deviceUserId, s]));
    for (const [deviceUserId, punchedAt] of latest) {
      const row = byId.get(deviceUserId);
      if (row && (row.fingerprint || row.checkedAt >= punchedAt)) continue;
      await setFingerprint(tx, { deviceId, deviceUserId }, true, punchedAt);
    }
  });
}

export type EmployeeSync = {
  deviceId: string;
  deviceName: string;
  deviceUserId: string;
  /** null = never sent to this machine */
  state: JobState | null;
  errorCode: string | null;
  errorMessage: string | null;
  fingerprint: boolean | null;
};

/** For each employee and active machine: the state of their ID, and of older IDs still being removed. */
export async function getEmployeeSync(employees: EmployeeKeys[], now = new Date()): Promise<Map<string, EmployeeSync[]>> {
  const [devices, jobs, users] = await Promise.all([
    db.device.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.deviceJob.findMany({
      where: { employeeId: { in: employees.map((e) => e.id) } },
      orderBy: { seq: "desc" },
      distinct: ["deviceId", "deviceUserId"],
    }),
    db.deviceUser.findMany(),
  ]);
  const fingerprints = new Map(users.map((u) => [`${u.deviceId}|${u.deviceUserId}`, u.fingerprint]));
  const jobsByEmployee = new Map<string, DeviceJob[]>();
  for (const job of jobs) jobsByEmployee.set(job.employeeId, [...(jobsByEmployee.get(job.employeeId) ?? []), job]);

  return new Map(
    employees.map((employee) => [
      employee.id,
      devices.flatMap((device) => {
        const own = (jobsByEmployee.get(employee.id) ?? []).filter((j) => j.deviceId === device.id);
        const entry = (deviceUserId: string, job: DeviceJob | undefined): EmployeeSync => ({
          deviceId: device.id,
          deviceName: device.name,
          deviceUserId,
          state: job ? jobState(job, now) : null,
          errorCode: job?.errorCode ?? null,
          errorMessage: job?.errorMessage ?? null,
          fingerprint: fingerprints.get(`${device.id}|${deviceUserId}`) ?? null,
        });
        const main = entry(employee.deviceUserId, own.find((j) => j.deviceUserId === employee.deviceUserId));
        const others = own
          .filter((j) => j.deviceUserId !== employee.deviceUserId && j.status !== "DONE" && j.status !== "REPLACED")
          .map((j) => entry(j.deviceUserId, j));
        return [main, ...others];
      }),
    ]),
  );
}
