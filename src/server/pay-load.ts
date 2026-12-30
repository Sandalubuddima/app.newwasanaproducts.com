import type { Prisma } from "@/generated/prisma/client";
import { calculateSectionDay, compareDays, type PersonChange, type Rules, type SectionDay } from "@/services/pay";
import { ValueBook } from "@/services/pay-values";
import { colomboDate, datesBetween, fromDbDate, toDbDate, type DateString } from "@/services/time";
import { ensureDays } from "./attendance";
import { db, type Tx } from "./db";

/** Runs one pay change at a time, so what was checked is still true when it is saved. */
export function payTransaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(74202)`;
      return run(tx);
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

const dayKey = (id: string, date: DateString) => `${id}|${date}`;
const byNumber = new Intl.Collator("en", { numeric: true });

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(key(row));
    if (list) list.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

export const toValueRow = (v: { seq: number; key: string; sectionId: string | null; itemId: string | null; employeeId: string | null; value: string | null; startDate: Date }) => ({
  seq: v.seq,
  key: v.key,
  subjectId: v.sectionId ?? v.itemId ?? v.employeeId,
  value: v.value,
  startDate: fromDbDate(v.startDate),
});

/** The first day that can have pay: the first section exists and there is attendance or production. */
export async function payStart(client: Tx = db): Promise<DateString> {
  const [method, attendance, production] = await Promise.all([
    client.payValue.aggregate({ where: { key: "method" }, _min: { startDate: true } }),
    client.dailyAttendance.aggregate({ _min: { date: true } }),
    client.productionEntry.aggregate({ _min: { date: true } }),
  ]);
  const data = [attendance._min.date, production._min.date].filter((d) => d !== null).map(fromDbDate).sort()[0];
  if (!method._min.startDate || !data) return colomboDate(new Date());
  return [fromDbDate(method._min.startDate), data].sort()[1];
}

/** Brings attendance up to date before pay is read from it. Call outside a transaction. */
export async function preparePay(to: DateString, now = new Date()): Promise<void> {
  // Attendance creates missing days itself; start early enough to include days nobody has opened yet.
  const first = await db.payValue.aggregate({ where: { key: "method" }, _min: { startDate: true } });
  if (first._min.startDate) await ensureDays({ from: fromDbDate(first._min.startDate), to, now });
}

export type StoredDay = Prisma.PayDayGetPayload<{ include: { changes: true } }>;
export type Difference = {
  sectionId: string;
  date: DateString;
  current: SectionDay;
  people: PersonChange[];
  /** The new calculation is not complete yet, so it can only be rejected */
  blocked: boolean;
};

export type PayContext = Awaited<ReturnType<typeof loadPay>>;

/** Everything needed to calculate any section on any day of the range. */
export async function loadPay(range: { from: DateString; to: DateString }, client: Tx = db) {
  const { from, to } = range;
  const date = { gte: toDbDate(from), lte: toDbDate(to) };
  const [values, sections, employees, attendance, decisions, moves, production, stored, entries, confirmations] = await Promise.all([
    client.payValue.findMany({ orderBy: { seq: "asc" } }),
    client.paySection.findMany({ include: { items: { orderBy: { sort: "asc" } } }, orderBy: { sort: "asc" } }),
    client.employee.findMany({ select: { id: true, employeeNo: true, name: true, joinDate: true, inactiveSince: true, active: true } }),
    client.dailyAttendance.findMany({ where: { date } }),
    client.payDecision.findMany({ where: { date } }),
    client.paySectionMove.findMany({ where: { date } }),
    client.productionEntry.findMany({ where: { date }, include: { workers: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    client.payDay.findMany({ where: { date }, include: { changes: { orderBy: { seq: "asc" } } } }),
    client.payEntry.findMany({ where: { date: { lte: toDbDate(to) } }, orderBy: [{ date: "asc" }, { seq: "asc" }] }),
    client.payConfirmation.findMany(),
  ]);

  const book = new ValueBook(values.map(toValueRow));
  // The fixed order for leftover cents and for every list.
  employees.sort((a, b) => byNumber.compare(a.employeeNo, b.employeeNo) || (a.id < b.id ? -1 : 1));
  const byPerson = <T extends { employeeId: string; date: Date }>(rows: T[]) =>
    new Map(rows.map((r) => [dayKey(r.employeeId, fromDbDate(r.date)), r]));
  const [attendanceOn, decisionOn, moveOn] = [byPerson(attendance), byPerson(decisions), byPerson(moves)];
  const productionOn = groupBy(production, (p) => dayKey(p.sectionId, fromDbDate(p.date)));
  const storedOn = new Map(stored.map((d) => [dayKey(d.sectionId, fromDbDate(d.date)), d]));
  const cache = new Map<string, SectionDay | null>();

  const rulesOn = (sectionId: string, on: DateString, values: ValueBook): Rules | null => {
    const method = values.at("method", sectionId, on);
    if (!method || !values.isActive("active", sectionId, on)) return null;
    const number = (key: "shiftStart" | "shiftEnd" | "dayPay" | "hourlyRate" | "partHour") => values.number(key, sectionId, on);
    return {
      method: method as Rules["method"],
      split: values.at("split", sectionId, on) as Rules["split"],
      shiftStart: number("shiftStart"),
      shiftEnd: number("shiftEnd"),
      dayPay: number("dayPay"),
      hourlyRate: number("hourlyRate"),
      partHour: number("partHour"),
      halfDay: values.number("halfDay", null, on),
      late: values.number("late", null, on),
      minimumWage: values.number("minimumWage", null, on),
      normalHours: values.number("normalHours", null, on),
    };
  };

  const sectionOf = (employeeId: string, on: DateString, values = book): string | null =>
    moveOn.get(dayKey(employeeId, on))?.sectionId ?? values.at("section", employeeId, on);

  const employedOn = (on: DateString) =>
    employees.filter((e) => fromDbDate(e.joinDate) <= on && (!e.inactiveSince || on <= fromDbDate(e.inactiveSince)));

  function compute(sectionId: string, on: DateString, values: ValueBook): SectionDay | null {
    const section = sections.find((s) => s.id === sectionId);
    const rules = section && rulesOn(sectionId, on, values);
    if (!rules) return null;
    const quantities = productionOn.get(dayKey(sectionId, on)) ?? [];
    return calculateSectionDay({
      sectionId,
      name: section.name,
      nameSi: section.nameSi,
      date: on,
      rules,
      people: employedOn(on)
        .filter((e) => sectionOf(e.id, on, values) === sectionId)
        .map((e) => ({
          employeeId: e.id,
          employeeNo: e.employeeNo,
          name: e.name,
          basic: values.number("basic", e.id, on),
          attendance: attendanceOn.get(dayKey(e.id, on)) ?? null,
          decision: pickDecision(decisionOn.get(dayKey(e.id, on))),
        })),
      items: section.items
        .filter((i) => values.isActive("itemActive", i.id, on) || quantities.some((q) => q.itemId === i.id))
        .map((i) => ({ itemId: i.id, name: i.name, nameSi: i.nameSi, unit: i.unit, rate: values.number("rate", i.id, on) })),
      quantities: quantities.map((q) => ({
        itemId: q.itemId,
        quantity: Math.round(q.quantity.toNumber() * 100),
        workers: q.workers.map((w) => w.employeeId),
      })),
    });
  }

  /** The calculation with today's data and settings. null = the section does not run on this day. */
  function current(sectionId: string, on: DateString, values = book): SectionDay | null {
    if (values !== book) return compute(sectionId, on, values);
    const key = dayKey(sectionId, on);
    if (!cache.has(key)) cache.set(key, compute(sectionId, on, book));
    return cache.get(key)!;
  }

  const storedDay = (sectionId: string, on: DateString) => storedOn.get(dayKey(sectionId, on)) ?? null;
  const statusOf = (sectionId: string, on: DateString) => storedDay(sectionId, on)?.status ?? "DRAFT";

  /** What counts for this day: the approved copy if there is one, otherwise the live calculation. */
  function shown(sectionId: string, on: DateString): SectionDay | null {
    const row = storedDay(sectionId, on);
    return row && row.status !== "DRAFT" ? (row.result as unknown as SectionDay) : current(sectionId, on);
  }

  /** Answers given since the latest approval. */
  const answers = (row: StoredDay) => row.changes.filter((c) => c.createdAt >= row.approvedAt!);

  /** The approved copy plus the differences the owner has accepted since. */
  function effective(sectionId: string, on: DateString): SectionDay | null {
    const row = storedDay(sectionId, on);
    if (!row || row.status === "DRAFT") return current(sectionId, on);
    return (answers(row).findLast((c) => c.accepted) ?? row).result as unknown as SectionDay;
  }

  /** A difference between an approved day and today's calculation that nobody has answered yet. */
  function difference(sectionId: string, on: DateString): Difference | null {
    const row = storedDay(sectionId, on);
    if (!row || row.status === "DRAFT") return null;
    const paid = effective(sectionId, on)!;
    const now = current(sectionId, on) ?? {
      ...paid, people: [], lines: [], present: 0, target: null, value: null, difference: null,
      missing: [], problems: [], topics: [], empty: true, ready: true,
    };
    const people = compareDays(paid, now);
    if (people.length === 0) return null;
    const last = answers(row).at(-1);
    if (last && compareDays(last.result as unknown as SectionDay, now).length === 0) return null;
    return { sectionId, date: on, current: now, people, blocked: !now.ready && !now.empty };
  }

  const dates = from <= to ? datesBetween(from, to) : [];

  /** Every answered-for difference in the range, oldest first. */
  const differences = () =>
    dates.flatMap((on) => sections.map((s) => difference(s.id, on)).filter((d) => d !== null));

  /** Settings that still need the company's confirmation before this day can be locked. */
  const unconfirmed = (day: SectionDay) =>
    confirmations.filter((c) => !c.confirmedAt && day.topics.some((t) => t.topic === c.topic && (t.itemId ?? null) === c.itemId));

  /** Running accounts of a group section at the end of a day. */
  function balances(sectionId: string, until: DateString) {
    const people = new Map<string, number>();
    let group = 0;
    /** Days whose difference is not known yet, so the balance does not contain them */
    let open = 0;
    const add = (id: string, cents: number) => people.set(id, (people.get(id) ?? 0) + cents);
    for (const on of dates) {
      if (on > until) break;
      const day = shown(sectionId, on);
      if (!day || day.empty || day.rules.method !== "GROUP") continue;
      if (day.difference === null) open += 1;
      group += day.difference ?? 0;
      for (const p of day.people) if (p.share) add(p.employeeId, p.share);
    }
    for (const e of entries) {
      if (e.account !== "RUNNING" || e.sectionId !== sectionId || fromDbDate(e.date) > until) continue;
      group += e.cents;
      if (e.employeeId) add(e.employeeId, e.cents);
    }
    return { group, people, open };
  }

  return {
    from, to, dates, book, sections, employees, entries, confirmations, attendanceOn, decisionOn, moveOn,
    sectionOf, employedOn, rulesOn, current, storedDay, statusOf, shown, effective, difference, differences, unconfirmed, balances,
    production: (sectionId: string, on: DateString) => productionOn.get(dayKey(sectionId, on)) ?? [],
    attendance: (employeeId: string, on: DateString) => attendanceOn.get(dayKey(employeeId, on)) ?? null,
    decision: (employeeId: string, on: DateString) => decisionOn.get(dayKey(employeeId, on)) ?? null,
    move: (employeeId: string, on: DateString) => moveOn.get(dayKey(employeeId, on)) ?? null,
  };
}

const pickDecision = (d: { kind: "FULL" | "HALF" | "NONE" | "AMOUNT"; cents: number | null; reason: string } | undefined) =>
  d ? { kind: d.kind, cents: d.cents, reason: d.reason } : null;

/** For pages: attendance brought up to date, then everything from the first pay day to `to`. */
export async function openPay(to: DateString, now = new Date()): Promise<PayContext> {
  await preparePay(to, now);
  return loadPay({ from: await payStart(), to });
}
