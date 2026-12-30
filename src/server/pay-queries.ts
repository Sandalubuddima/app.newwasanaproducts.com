import { payOf, type PersonDay, type SectionDay } from "@/services/pay";
import { VALUES, type Method, type ValueKey } from "@/services/pay-values";
import { lastPeriodEnd } from "@/services/pay-period";
import { addDays, colomboDate, datesBetween, fromDbDate, monthRange, type DateString } from "@/services/time";
import { ensureDays } from "./attendance";
import { db } from "./db";
import { hasValue } from "./pay-changes";
import { differenceToken, settlementPlan } from "./pay-days";
import { loadPay, openPay, type Difference, type PayContext } from "./pay-load";

type Named = { name: string; nameSi: string | null };
const named = (s: Named) => ({ name: s.name, nameSi: s.nameSi });

// ───────────── Daily entry (no amounts: managers see this) ─────────────

export async function getEntryDay(date: DateString) {
  await ensureDays({ from: date, to: date });
  const ctx = await loadPay({ from: date, to: date });
  const running = ctx.sections.filter((s) => ctx.current(s.id, date));
  return {
    noSection: ctx.employedOn(date).filter((e) => !running.some((s) => s.id === ctx.sectionOf(e.id, date))).map((e) => ({ id: e.id, name: `${e.employeeNo} · ${e.name}` })),
    sections: running.map((section) => {
      const now = ctx.current(section.id, date)!;
      const status = ctx.statusOf(section.id, date);
      // Built field by field, so no rate, basic or amount can slip into the page.
      return {
        id: section.id,
        ...named(section),
        method: now.rules.method as Method,
        status,
        version: ctx.storedDay(section.id, date)?.version ?? 0,
        ready: now.ready,
        empty: now.empty,
        problems: now.problems,
        settingsMissing: now.missing.length > 0,
        items: now.lines.map((l) => ({ id: l.itemId, name: l.name, nameSi: l.nameSi, unit: l.unit })),
        entries: ctx.production(section.id, date).map((p) => ({ itemId: p.itemId, quantity: p.quantity.toNumber(), employeeIds: p.workers.map((w) => w.employeeId) })),
        people: now.people.map((p) => ({
          id: p.employeeId,
          employeeNo: p.employeeNo,
          name: p.name,
          attendance: ctx.attendance(p.employeeId, date)?.status ?? null,
          inAt: p.inAt,
          outAt: p.outAt,
          state: p.state === "NOT_SET" ? ("PAID" as const) : p.state,
          issues: p.issues,
          decision: p.decision && { kind: p.decision.kind, reason: p.decision.reason },
          moved: ctx.move(p.employeeId, date) !== null,
        })),
      };
    }),
  };
}
export type EntryDay = Awaited<ReturnType<typeof getEntryDay>>;
export type EntrySection = EntryDay["sections"][number];

// ───────────── Differences on approved days ─────────────

function describeDifference(ctx: PayContext, d: Difference) {
  return {
    sectionId: d.sectionId,
    ...named(ctx.sections.find((s) => s.id === d.sectionId)!),
    date: d.date,
    status: ctx.statusOf(d.sectionId, d.date),
    blocked: d.blocked,
    token: differenceToken(d),
    people: d.people.map((p) => ({
      employeeId: p.employeeId,
      name: `${p.employeeNo} ${p.name}`,
      payBefore: payOf(p.before), payAfter: payOf(p.after),
      shareBefore: p.before.share, shareAfter: p.after.share,
    })),
  };
}
export type DifferenceRow = ReturnType<typeof describeDifference>;

// ───────────── Papadam day sheet, and the same for every section ─────────────

export async function getDaySheet(sectionId: string, date: DateString) {
  const ctx = await openPay(date);
  const section = ctx.sections.find((s) => s.id === sectionId);
  if (!section) return null;
  const day = ctx.shown(sectionId, date);
  const row = ctx.storedDay(sectionId, date);
  const difference = ctx.difference(sectionId, date);
  const before = ctx.balances(sectionId, addDays(date, -1));
  const after = ctx.balances(sectionId, date);
  const entries = ctx.entries.filter((e) => e.account === "RUNNING" && e.sectionId === sectionId && fromDbDate(e.date) === date);
  return {
    section: { id: section.id, ...named(section) },
    day,
    status: ctx.statusOf(sectionId, date),
    approvedAt: row?.approvedAt ?? null,
    approvedBy: row?.approvedBy ?? null,
    lockedAt: row?.lockedAt ?? null,
    lockedBy: row?.lockedBy ?? null,
    accepted: row?.changes.some((c) => c.accepted) ?? false,
    unconfirmed: day ? ctx.unconfirmed(day).map((c) => c.topic) : [],
    difference: difference && describeDifference(ctx, difference),
    balance: {
      before: before.group,
      after: after.group,
      /** Opening balances, accepted differences and settlements dated this day */
      other: entries.reduce((n, e) => n + e.cents, 0),
      open: after.open,
      people: Object.fromEntries(after.people),
    },
  };
}
export type DaySheet = NonNullable<Awaited<ReturnType<typeof getDaySheet>>>;

// ───────────── Section summary ─────────────

const NO_TOTALS = { base: 0, hours: 0, piece: 0, share: 0, settled: 0, other: 0 };
export type PayTotals = typeof NO_TOTALS;
/** What an employee is to be paid: shares wait in the running account until they are settled. */
export const totalPay = (t: PayTotals) => t.base + t.hours + t.piece + t.settled + t.other;

export async function getSummary(range: { from: DateString; to: DateString }, today = colomboDate(new Date())) {
  const to = range.to < today ? range.to : today;
  const ctx = await openPay(to < range.from ? range.from : to);
  const dates = range.from <= to ? datesBetween(range.from, to) : [];
  const people = new Map<string, PayTotals>();
  const totalsOf = (id: string) => {
    if (!people.has(id)) people.set(id, { ...NO_TOTALS });
    return people.get(id)!;
  };

  const sections = ctx.sections.map((section) => {
    const sum = { present: 0, base: 0, hours: 0, piece: 0, target: 0, value: 0, difference: 0 };
    const days = dates.flatMap((date) => {
      const day = ctx.shown(section.id, date);
      if (!day || (day.empty && ctx.statusOf(section.id, date) === "DRAFT")) return [];
      const pay = day.people.reduce((n, p) => n + p.base + p.hours + p.piece, 0);
      for (const p of day.people) {
        sum.base += p.base;
        sum.hours += p.hours;
        sum.piece += p.piece;
        const totals = totalsOf(p.employeeId);
        totals.base += p.base;
        totals.hours += p.hours;
        totals.piece += p.piece;
        totals.share += p.share ?? 0;
      }
      sum.present += day.present;
      sum.target += day.target ?? 0;
      sum.value += day.value ?? 0;
      sum.difference += day.difference ?? 0;
      const status = ctx.statusOf(section.id, date);
      return [{
        date,
        status,
        present: day.present,
        pay,
        difference: day.difference,
        ready: day.ready,
        decide: day.people.filter((p) => p.state === "DECIDE").length,
        waiting: day.people.filter((p) => p.state === "WAITING").length,
        missing: day.missing.length > 0,
        problems: day.problems.length > 0,
        warnings: day.people.filter((p) => p.warnings.length > 0).length,
        lockable: status === "APPROVED" && !ctx.difference(section.id, date) && ctx.unconfirmed(day).length === 0,
        unconfirmed: status !== "LOCKED" && ctx.unconfirmed(day).length > 0,
      }];
    });
    const method = (ctx.book.at("method", section.id, to) ?? ctx.book.last("method", section.id)) as Method | null;
    const balance = method === "GROUP" ? ctx.balances(section.id, to).group : null;
    return { id: section.id, ...named(section), method, sum, days, balance };
  });

  for (const e of ctx.entries) {
    const date = fromDbDate(e.date);
    if (!e.employeeId || e.account !== "PAY" || date < range.from || date > to) continue;
    totalsOf(e.employeeId)[e.kind === "SETTLEMENT" ? "settled" : "other"] += e.cents;
  }
  return {
    sections: sections.filter((s) => s.days.length > 0 || ctx.rulesOn(s.id, to, ctx.book)),
    people: ctx.employees.filter((e) => people.has(e.id)).map((e) => ({ id: e.id, employeeNo: e.employeeNo, name: e.name, totals: people.get(e.id)! })),
    differences: ctx.differences().map((d) => describeDifference(ctx, d)),
  };
}
export type Summary = Awaited<ReturnType<typeof getSummary>>;

// ───────────── One employee ─────────────

export async function getEmployeePay(employeeId: string, month: string, now = new Date()) {
  const today = colomboDate(now);
  const range = monthRange(month);
  const to = range.to < today ? range.to : today;
  const ctx = await openPay(to, now);
  const employee = ctx.employees.find((e) => e.id === employeeId);
  if (!employee) return null;
  const totals = { ...NO_TOTALS };
  const days: { date: DateString; status: ReturnType<PayContext["statusOf"]>; section: Named; sectionId: string; person: PersonDay; day: SectionDay; moved: boolean }[] = [];
  for (const date of range.from <= to ? datesBetween(range.from, to) : []) {
    for (const section of ctx.sections) {
      const day = ctx.shown(section.id, date);
      const person = day?.people.find((p) => p.employeeId === employeeId);
      if (!day || !person) continue;
      // Skip days before attendance was in use, and days that are still to come.
      if (person.state === "ABSENT" && !person.decision && !ctx.attendance(employeeId, date)) continue;
      days.push({ date, status: ctx.statusOf(section.id, date), section: named(day), sectionId: section.id, person, day, moved: ctx.move(employeeId, date)?.sectionId === section.id });
      totals.base += person.base;
      totals.hours += person.hours;
      totals.piece += person.piece;
      totals.share += person.share ?? 0;
    }
  }
  const mine = ctx.entries.filter((e) => e.employeeId === employeeId);
  const inMonth = mine.filter((e) => fromDbDate(e.date) >= range.from && fromDbDate(e.date) <= to);
  for (const e of inMonth) if (e.account === "PAY") totals[e.kind === "SETTLEMENT" ? "settled" : "other"] += e.cents;
  const undone = new Set(mine.map((e) => e.reversesId));

  const running = ctx.sections.flatMap((section) => {
    const [start, end] = [addDays(range.from, -1), to].map((d) => ctx.balances(section.id, d).people.get(employeeId) ?? 0);
    const used = start !== 0 || end !== 0 || days.some((d) => d.sectionId === section.id && d.person.share !== null) || inMonth.some((e) => e.sectionId === section.id && e.account === "RUNNING");
    return used ? [{ ...named(section), start, end }] : [];
  });

  return {
    employee: { id: employee.id, employeeNo: employee.employeeNo, name: employee.name },
    days,
    totals,
    running,
    entries: inMonth.map((e) => ({
      id: e.id, date: fromDbDate(e.date), account: e.account, kind: e.kind, cents: e.cents, reason: e.reason, byName: e.byName,
      reversal: e.reversesId !== null,
      canUndo: !e.reversesId && !undone.has(e.id) && e.kind !== "SETTLEMENT" && e.kind !== "DAY_CHANGE",
    })),
  };
}
export type EmployeePay = NonNullable<Awaited<ReturnType<typeof getEmployeePay>>>;

// ───────────── Running accounts ─────────────

export async function getAccounts(sectionId: string, now = new Date()) {
  const today = colomboDate(now);
  const ctx = await openPay(today, now);
  const section = ctx.sections.find((s) => s.id === sectionId);
  if (!section) return null;
  const { group, people, open } = ctx.balances(sectionId, today);
  const period = ctx.book.at("settlement", sectionId, today);
  const to = period && lastPeriodEnd(period, today);
  const plan = to ? settlementPlan(ctx, sectionId, to) : null;
  const undone = new Set(ctx.entries.map((e) => e.reversesId));
  const nameOf = new Map(ctx.employees.map((e) => [e.id, `${e.employeeNo} ${e.name}`]));
  return {
    section: { id: section.id, ...named(section) },
    group,
    open,
    people: ctx.employees
      .filter((e) => people.has(e.id) || ctx.sectionOf(e.id, today) === sectionId)
      .map((e) => ({ id: e.id, name: nameOf.get(e.id)!, cents: people.get(e.id) ?? 0 })),
    openings: ctx.entries
      .filter((e) => e.sectionId === sectionId && e.account === "RUNNING" && e.kind !== "DAY_CHANGE")
      .map((e) => ({
        id: e.id, date: fromDbDate(e.date), kind: e.kind, cents: e.cents, reason: e.reason, byName: e.byName,
        who: e.employeeId ? nameOf.get(e.employeeId)! : null,
        canUndo: e.kind === "OPENING" && !e.reversesId && !undone.has(e.id),
      }))
      .reverse(),
    period,
    settlement: plan && {
      to: to!,
      token: plan.token,
      confirmed: plan.confirmed,
      openDays: plan.openDays,
      amounts: plan.amounts.map(([id, cents]) => ({ name: nameOf.get(id)!, cents })),
    },
  };
}

// ───────────── Pay settings ─────────────

const historyRow = (v: { id: string; value: string | null; oldValue: string | null; startDate: Date; note: string | null; byName: string; createdAt: Date }) => ({
  id: v.id, value: v.value, oldValue: v.oldValue, startDate: fromDbDate(v.startDate), note: v.note, byName: v.byName, createdAt: v.createdAt,
});
export type HistoryRow = ReturnType<typeof historyRow>;
export type SettingValue = { key: ValueKey; subjectId: string | null; value: string | null; next: { value: string | null; startDate: DateString } | null; history: HistoryRow[] };

async function settingReader(today: DateString) {
  const [ctx, rows] = await Promise.all([
    loadPay({ from: today, to: today }),
    db.payValue.findMany({ orderBy: [{ startDate: "desc" }, { seq: "desc" }] }),
  ]);
  const read = (key: ValueKey, subjectId: string | null): SettingValue => {
    const next = ctx.book.next(key, subjectId, today);
    return {
      key,
      subjectId,
      value: ctx.book.at(key, subjectId, today),
      next: next && { value: next.value, startDate: next.startDate },
      history: rows.filter((r) => r.key === key && (r.sectionId ?? r.itemId ?? r.employeeId) === subjectId).map(historyRow),
    };
  };
  return { ctx, read };
}

const keysOf = (scope: string) => (Object.keys(VALUES) as ValueKey[]).filter((k) => VALUES[k].scope === scope);

export async function getSettings(now = new Date()) {
  const today = colomboDate(now);
  const { ctx, read } = await settingReader(today);
  return {
    company: keysOf("company").map((key) => read(key, null)),
    confirmations: ctx.confirmations.map((c) => ({
      id: c.id,
      topic: c.topic,
      item: c.itemId ? named(ctx.sections.flatMap((s) => s.items).find((i) => i.id === c.itemId)!) : null,
      confirmedAt: c.confirmedAt,
      byName: c.byName,
      hasValue: hasValue(ctx, c),
    })),
    sections: ctx.sections.map((section) => {
      const method = (ctx.book.at("method", section.id, today) ?? ctx.book.last("method", section.id)) as Method | null;
      return {
        id: section.id,
        ...named(section),
        method,
        active: ctx.book.isActive("active", section.id, today),
        status: read("active", section.id),
        values: keysOf("section")
          .filter((key) => {
            const definition = VALUES[key];
            return key !== "active" && (!("methods" in definition) || (definition.methods as readonly Method[]).includes(method!));
          })
          .map((key) => read(key, section.id)),
        items: section.items.map((item) => ({
          id: item.id,
          ...named(item),
          unit: item.unit,
          active: ctx.book.isActive("itemActive", item.id, today),
          status: read("itemActive", item.id),
          rate: read("rate", item.id),
          meaning: ctx.confirmations.some((c) => c.itemId === item.id) ? read("meaning", item.id) : null,
        })),
      };
    }),
    employees: ctx.employees
      .filter((e) => e.active)
      .map((e) => ({ id: e.id, employeeNo: e.employeeNo, name: e.name, basic: read("basic", e.id), section: read("section", e.id) })),
  };
}
export type Settings = Awaited<ReturnType<typeof getSettings>>;

export async function getEmployeeSettings(employeeId: string, now = new Date()) {
  const { ctx, read } = await settingReader(colomboDate(now));
  return {
    basic: read("basic", employeeId),
    section: read("section", employeeId),
    sections: ctx.sections.map((s) => ({ id: s.id, ...named(s) })),
  };
}

/** Section names for the employee list. Not secret: no amounts. */
export async function getSectionNames(today: DateString) {
  const ctx = await loadPay({ from: today, to: today });
  return new Map(ctx.employees.map((e) => [e.id, ctx.sections.find((s) => s.id === ctx.sectionOf(e.id, today)) ?? null]));
}
