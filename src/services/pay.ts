/**
 * The pay calculation. Pure functions: every amount, rate and time comes in as an argument, and
 * a missing one (null) is reported as "Not set" instead of being replaced by a number from here.
 * Money is whole cents. Quantities are whole hundredths (2.5 kg = 250).
 */
import type { Method, Topic, ValueKey } from "./pay-values";
import { shiftTimes } from "./attendance";
import { MINUTE_MS, toLocalDateTime, type DateString } from "./time";

export type Rules = {
  method: Method;
  split: "EQUAL" | "PROPORTIONAL" | null;
  shiftStart: number | null;
  shiftEnd: number | null;
  dayPay: number | null;
  hourlyRate: number | null;
  /** Part hours count in completed steps of this many minutes */
  partHour: number | null;
  halfDay: number | null;
  /** Late or early minutes that need no decision */
  late: number | null;
  minimumWage: number | null;
  normalHours: number | null;
};

export type Attendance = {
  status: "PENDING" | "IN" | "PRESENT" | "ABSENT" | "MISSING_OUT" | "OFF";
  firstIn: Date | null;
  lastOut: Date | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
};
export type Decision = { kind: "FULL" | "HALF" | "NONE" | "AMOUNT"; cents: number | null; reason: string };
export type PersonInput = {
  employeeId: string;
  employeeNo: string;
  name: string;
  basic: number | null;
  attendance: Attendance | null;
  decision: Decision | null;
};
export type ItemInput = { itemId: string; name: string; nameSi: string | null; unit: string | null; rate: number | null };
/** No workers = made by the whole group. Several workers = shared equally. */
export type QuantityInput = { itemId: string; quantity: number; workers: string[] };

export type DayInput = {
  sectionId: string;
  name: string;
  nameSi: string | null;
  date: DateString;
  rules: Rules;
  /** In the fixed order used for leftover cents: by employee number */
  people: PersonInput[];
  items: ItemInput[];
  quantities: QuantityInput[];
};

export type Issue = { kind: "missingOut" | "late" | "early"; minutes: number };
export type Step =
  | { kind: "basic" | "dayPay"; amount: number; percent: number | null; cents: number }
  | { kind: "hours"; minutes: number; counted: number; rate: number; cents: number }
  | { kind: "piece"; itemId: string; quantity: number; workers: number; rate: number; total: number; cents: number }
  | { kind: "decided"; cents: number };
export type Missing = { key: ValueKey; name: string | null; nameSi: string | null };
export type Warning = "belowMinimum" | "aboveHours" | "noQuantity" | "quantityButAbsent";
export type Problem = "noProduction" | "nobodyPresent" | "notInSection";

export type PersonDay = {
  employeeId: string;
  employeeNo: string;
  name: string;
  basic: number | null;
  state: "PAID" | "ABSENT" | "WAITING" | "DECIDE" | "NOT_SET";
  issues: Issue[];
  decision: Decision | null;
  inAt: string | null;
  outAt: string | null;
  workedMinutes: number;
  /** The parts of the pay are kept apart, for EPF, ETF and OT later. */
  base: number;
  hours: number;
  piece: number;
  /** base + hours + piece; null while it cannot be calculated */
  pay: number | null;
  /** Share of the group's difference: goes to the running account, not to the pay */
  share: number | null;
  steps: Step[];
  warnings: Warning[];
};

export type SectionDay = {
  sectionId: string;
  name: string;
  nameSi: string | null;
  date: DateString;
  rules: Rules;
  lines: (ItemInput & { quantity: number | null; value: number | null })[];
  people: PersonDay[];
  present: number;
  /** Group production only */
  target: number | null;
  value: number | null;
  difference: number | null;
  missing: Missing[];
  problems: Problem[];
  /** Settings that shape this day and may still need the company's confirmation */
  topics: { topic: Topic; itemId: string | null }[];
  /** Nobody came and nothing was made */
  empty: boolean;
  /** Everything is known, so the day can be approved */
  ready: boolean;
};

/** a × b ÷ divisor, rounded half up. Exact for any size. For amounts of zero or more. */
export function multiplyDivide(a: number, b: number, divisor: number): number {
  const d = BigInt(divisor);
  return Number((BigInt(a) * BigInt(b) * BigInt(2) + d) / (d * BigInt(2)));
}

/**
 * Splits an amount by weight so that the parts add up to it exactly.
 * Leftover cents go one by one to the parts that lost most by rounding down; when equal, to the
 * one that comes first in the list.
 */
export function splitCents(total: number, weights: number[]): number[] {
  const sum = weights.reduce((n, w) => n + BigInt(w), BigInt(0));
  if (sum === BigInt(0)) throw new Error("splitCents needs a weight");
  const amount = BigInt(Math.abs(total));
  const parts = weights.map((w) => (amount * BigInt(w)) / sum);
  const lost = weights.map((w) => (amount * BigInt(w)) % sum);
  const leftover = Number(amount - parts.reduce((n, p) => n + p, BigInt(0)));
  const order = weights.map((_, i) => i).sort((a, b) => (lost[a] === lost[b] ? a - b : lost[a] > lost[b] ? -1 : 1));
  for (const index of order.slice(0, leftover)) parts[index] += BigInt(1);
  return parts.map((p) => (total < 0 && p > BigInt(0) ? -Number(p) : Number(p)));
}

const minutesBetween = (from: Date, to: Date) => Math.max(0, Math.floor((to.getTime() - from.getTime()) / MINUTE_MS));

export function calculateSectionDay(input: DayInput): SectionDay {
  const { rules, date, items } = input;
  const { method } = rules;
  const missing = new Map<string, Missing>();
  const need = (key: ValueKey, of: { name: string | null; nameSi?: string | null } = { name: null }) => {
    missing.set(`${key}|${of.name}`, { key, name: of.name, nameSi: of.nameSi ?? null });
  };
  const problems = new Set<Problem>();
  const topics = new Map<string, SectionDay["topics"][number]>();
  const uses = (topic: Topic, itemId: string | null = null) => topics.set(`${topic}|${itemId}`, { topic, itemId });

  const byShift = method === "HOURS" || method === "FIXED";
  const shift =
    byShift && rules.shiftStart !== null && rules.shiftEnd !== null
      ? shiftTimes(date, { startMinute: rules.shiftStart, endMinute: rules.shiftEnd })
      : null;

  /** What attendance alone cannot settle. Piece work is paid by quantity, so there it changes nothing. */
  const findIssues = (a: Attendance): Issue[] => {
    if (method === "PIECE") return [];
    if (a.status === "MISSING_OUT") return [{ kind: "missingOut", minutes: 0 }];
    const late = shift ? minutesBetween(shift.start, a.firstIn!) : byShift ? 0 : a.lateMinutes;
    const early = shift ? minutesBetween(a.lastOut!, shift.end) : byShift ? 0 : a.earlyLeaveMinutes;
    if (late || early) uses("late");
    const allowed = rules.late ?? 0;
    return [
      ...(late > allowed ? [{ kind: "late" as const, minutes: late }] : []),
      ...(early > allowed ? [{ kind: "early" as const, minutes: early }] : []),
    ];
  };

  const people = input.people.map((p): PersonDay => {
    const a = p.attendance;
    const day: PersonDay = {
      employeeId: p.employeeId,
      employeeNo: p.employeeNo,
      name: p.name,
      basic: p.basic,
      state: "ABSENT",
      issues: [],
      decision: null,
      inAt: a?.firstIn ? toLocalDateTime(a.firstIn) : null,
      outAt: a?.lastOut ? toLocalDateTime(a.lastOut) : null,
      workedMinutes: a?.workedMinutes ?? 0,
      base: 0,
      hours: 0,
      piece: 0,
      pay: 0,
      share: null,
      steps: [],
      warnings: [],
    };
    if (!a || a.status === "ABSENT" || a.status === "OFF") return day;
    if (method === "PIECE") return { ...day, state: "PAID" };
    if (a.status === "PENDING" || a.status === "IN") return { ...day, state: "WAITING", pay: null };

    day.issues = findIssues(a);
    day.decision = p.decision;
    const kind = p.decision?.kind ?? (day.issues.length ? null : "FULL");
    if (kind === null) return { ...day, state: "DECIDE", pay: null };
    if (kind === "NONE") return day;
    if (kind === "AMOUNT") {
      const cents = p.decision!.cents!;
      return { ...day, state: "PAID", base: cents, pay: cents, steps: [{ kind: "decided", cents }] };
    }

    let complete = true;
    const missingValue = (key: ValueKey, of?: { name: string }) => {
      need(key, of);
      complete = false;
    };
    const full = method === "GROUP" ? p.basic : rules.dayPay;
    if (full === null) missingValue(method === "GROUP" ? "basic" : "dayPay", method === "GROUP" ? { name: p.name } : undefined);
    if (byShift && rules.shiftStart === null) missingValue("shiftStart");
    if (byShift && rules.shiftEnd === null) missingValue("shiftEnd");
    if (kind === "HALF") {
      uses("halfDay");
      if (rules.halfDay === null) missingValue("halfDay");
    }
    let extra = 0;
    if (method === "HOURS" && shift && a.lastOut) {
      extra = minutesBetween(a.firstIn! > shift.end ? a.firstIn! : shift.end, a.lastOut);
      if (extra > 0) {
        if (extra % 60 !== 0) uses("partHour");
        if (rules.hourlyRate === null) missingValue("hourlyRate");
        if (rules.partHour === null) missingValue("partHour");
      }
    }
    if (!complete) return { ...day, state: "NOT_SET", pay: null };

    const percent = kind === "HALF" ? rules.halfDay! : null;
    const base = percent === null ? full! : multiplyDivide(full!, percent, 100);
    const steps: Step[] = [{ kind: method === "GROUP" ? "basic" : "dayPay", amount: full!, percent, cents: base }];
    let hours = 0;
    if (extra > 0) {
      const counted = extra - (extra % rules.partHour!);
      hours = multiplyDivide(counted, rules.hourlyRate!, 60);
      steps.push({ kind: "hours", minutes: extra, counted, rate: rules.hourlyRate!, cents: hours });
    }
    return { ...day, state: "PAID", base, hours, pay: base + hours, steps };
  });

  const itemById = new Map(items.map((i) => [i.itemId, i]));
  const lines = items.map((item) => {
    const entries = input.quantities.filter((q) => q.itemId === item.itemId);
    const quantity = entries.length ? entries.reduce((n, q) => n + q.quantity, 0) : null;
    if (quantity && item.rate === null) need("rate", item);
    if (quantity) uses("meaning", item.itemId);
    const value =
      quantity === null ? null
      : quantity === 0 ? 0
      : item.rate === null ? null
      : entries.reduce((n, q) => n + multiplyDivide(q.quantity, item.rate!, 100), 0);
    return { ...item, quantity, value };
  });
  const entered = input.quantities.length > 0;
  const made = lines.some((l) => l.quantity);

  if (method === "PIECE") {
    const byId = new Map(people.map((p) => [p.employeeId, p]));
    for (const { itemId, quantity, workers } of input.quantities) {
      const rate = itemById.get(itemId)?.rate ?? null;
      const inSection = workers.length > 0 && workers.every((id) => byId.has(id));
      if (!inSection) problems.add("notInSection");
      if (!inSection || quantity === 0) continue;
      // The list order decides who gets a leftover cent, not the order of ticking.
      const sharers = people.filter((p) => workers.includes(p.employeeId));
      if (rate === null) {
        for (const p of sharers) Object.assign(p, { state: "NOT_SET", pay: null });
        continue;
      }
      const total = multiplyDivide(quantity, rate, 100);
      splitCents(total, sharers.map(() => 1)).forEach((cents, index) => {
        const p = sharers[index];
        if (p.state === "ABSENT") {
          p.state = "PAID";
          p.warnings.push("quantityButAbsent");
        }
        p.piece += cents;
        if (p.pay !== null) p.pay += cents;
        p.steps.push({ kind: "piece", itemId, quantity, workers: sharers.length, rate, total, cents });
      });
    }
    for (const p of people) if (p.state === "PAID" && p.steps.length === 0) p.warnings.push("noQuantity");
  }

  const working = people.filter((p) => p.state === "PAID");
  const unfinished = people.some((p) => p.state !== "PAID" && p.state !== "ABSENT");
  let [target, value, difference]: (number | null)[] = [null, null, null];
  if (method === "GROUP") {
    if (!unfinished) target = working.reduce((n, p) => n + p.base, 0);
    if (entered && lines.every((l) => l.quantity === null || l.value !== null)) value = lines.reduce((n, l) => n + (l.value ?? 0), 0);
    if (working.length > 0) {
      uses("split");
      uses("settlement");
      if (!entered) problems.add("noProduction");
      if (rules.split === null) need("split");
    } else if (made && !unfinished) {
      problems.add("nobodyPresent");
    }
    if (target !== null && value !== null && !problems.has("nobodyPresent")) {
      difference = value - target;
      const weights = working.map((p) => (rules.split === "EQUAL" ? 1 : p.base));
      if (rules.split !== null && working.length > 0) {
        if (weights.some((w) => w > 0)) splitCents(difference, weights).forEach((cents, i) => (working[i].share = cents));
        else need("basic");
      }
    }
  }

  for (const p of working) {
    if (p.pay === null) continue;
    if (rules.minimumWage !== null && p.pay + (p.share ?? 0) < rules.minimumWage) p.warnings.push("belowMinimum");
    if (rules.normalHours !== null && p.workedMinutes > rules.normalHours) p.warnings.push("aboveHours");
  }

  const empty = !made && people.every((p) => p.state === "ABSENT" && p.decision === null);
  return {
    sectionId: input.sectionId,
    name: input.name,
    nameSi: input.nameSi,
    date,
    rules,
    lines,
    people,
    present: working.length,
    target,
    value,
    difference,
    missing: [...missing.values()],
    problems: [...problems],
    topics: [...topics.values()],
    empty,
    ready: !empty && !unfinished && missing.size === 0 && problems.size === 0,
  };
}

export type Amounts = { base: number; hours: number; piece: number; share: number };
export const NO_AMOUNTS: Amounts = { base: 0, hours: 0, piece: 0, share: 0 };
export const PARTS = ["base", "hours", "piece", "share"] as const;

export type PersonChange = { employeeId: string; employeeNo: string; name: string; before: Amounts; after: Amounts };

const amountsOf = (day: SectionDay | null) =>
  new Map((day?.people ?? []).map((p) => [p.employeeId, { p, amounts: { base: p.base, hours: p.hours, piece: p.piece, share: p.share ?? 0 } }]));

/** Whose amounts differ between two calculations of the same day. */
export function compareDays(before: SectionDay | null, after: SectionDay | null): PersonChange[] {
  const [a, b] = [amountsOf(before), amountsOf(after)];
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((id) => {
      const { employeeNo, name } = (b.get(id) ?? a.get(id))!.p;
      return { employeeId: id, employeeNo, name, before: a.get(id)?.amounts ?? NO_AMOUNTS, after: b.get(id)?.amounts ?? NO_AMOUNTS };
    })
    .filter((c) => PARTS.some((part) => c.before[part] !== c.after[part]))
    .sort((x, y) => (x.employeeNo < y.employeeNo ? -1 : 1));
}

export const payOf = (a: Amounts) => a.base + a.hours + a.piece;

/** Raises an amount by cents, or by hundredths of a percent (7.5% = 750). */
export function raise(cents: number, by: { cents: number } | { basisPoints: number }): number {
  return cents + ("cents" in by ? by.cents : multiplyDivide(cents, by.basisPoints, 10_000));
}
