import { clockToMinute, type DateString } from "./time";

/** The four ways to calculate pay. Only the methods live in the code; every amount is in the database. */
export const METHODS = ["GROUP", "PIECE", "HOURS", "FIXED"] as const;
export type Method = (typeof METHODS)[number];

type Kind = "money" | "clock" | "duration" | "percent" | "minutes" | "partHour" | "choice" | "text" | "active" | "section";
type Scope = "company" | "section" | "item" | "employee";
type Definition = { scope: Scope; kind: Kind; options?: readonly string[]; methods?: readonly Method[]; required?: boolean };

/** Every setting that is kept as dated rows in PayValue. */
export const VALUES = {
  minimumWage: { scope: "company", kind: "money" },
  normalHours: { scope: "company", kind: "duration" },
  halfDay: { scope: "company", kind: "percent" },
  late: { scope: "company", kind: "minutes" },
  method: { scope: "section", kind: "choice", options: METHODS, required: true },
  active: { scope: "section", kind: "active", required: true },
  split: { scope: "section", kind: "choice", options: ["EQUAL", "PROPORTIONAL"], methods: ["GROUP"] },
  settlement: { scope: "section", kind: "choice", options: ["WEEKLY", "MONTHLY"], methods: ["GROUP"] },
  shiftStart: { scope: "section", kind: "clock", methods: ["HOURS", "FIXED"] },
  shiftEnd: { scope: "section", kind: "clock", methods: ["HOURS", "FIXED"] },
  dayPay: { scope: "section", kind: "money", methods: ["HOURS", "FIXED"] },
  hourlyRate: { scope: "section", kind: "money", methods: ["HOURS"] },
  partHour: { scope: "section", kind: "partHour", methods: ["HOURS"] },
  rate: { scope: "item", kind: "money" },
  meaning: { scope: "item", kind: "text" },
  itemActive: { scope: "item", kind: "active", required: true },
  basic: { scope: "employee", kind: "money" },
  section: { scope: "employee", kind: "section" },
} as const satisfies Record<string, Definition>;

export type ValueKey = keyof typeof VALUES;
export const VALUE_KEYS = Object.keys(VALUES) as [ValueKey, ...ValueKey[]];
export const definition = (key: ValueKey): Definition => VALUES[key];

/** Settings the company may still have to confirm. */
export type Topic = "split" | "settlement" | "meaning" | "partHour" | "halfDay" | "late";

const wholeNumber = (text: string) => (/^\d{1,6}$/.test(text) ? Number(text) : null);

/** "102.50" → 10250. null = not a valid amount. */
export function parseMoney(text: string): number | null {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim().replaceAll(",", ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

/** Checks what a person typed and returns the text to store, or undefined when it is not valid. */
export function parseValue(key: ValueKey, input: string | null): string | null | undefined {
  const { kind, options, required } = definition(key);
  const text = input?.trim() ?? "";
  if (text === "") return required ? undefined : null;
  const whole = wholeNumber(text);
  switch (kind) {
    case "money": {
      const cents = parseMoney(text);
      return cents ? String(cents) : undefined;
    }
    case "clock":
    case "duration":
      return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? String(clockToMinute(text)) : undefined;
    case "percent":
      return whole !== null && whole <= 100 ? String(whole) : undefined;
    case "minutes":
      return whole !== null ? String(whole) : undefined;
    case "partHour":
      return whole && 60 % whole === 0 ? String(whole) : undefined;
    case "choice":
      return options!.includes(text) ? text : undefined;
    case "active":
      return text === "1" || text === "0" ? text : undefined;
    case "text":
    case "section":
      return text.length <= 200 ? text : undefined;
  }
}

export type ValueRow = {
  seq: number;
  key: string;
  /** The section, item or employee; null = the company */
  subjectId: string | null;
  value: string | null;
  startDate: DateString;
};

/** Finds the value that was valid on a day. */
export class ValueBook {
  private readonly rows = new Map<string, ValueRow[]>();

  constructor(private readonly all: readonly ValueRow[]) {
    for (const row of all) {
      const key = `${row.key}|${row.subjectId ?? ""}`;
      const list = this.rows.get(key);
      if (list) list.push(row);
      else this.rows.set(key, [row]);
    }
    for (const list of this.rows.values()) {
      list.sort((a, b) => (a.startDate === b.startDate ? a.seq - b.seq : a.startDate < b.startDate ? -1 : 1));
    }
  }

  /** The same book with changes that are not saved yet. */
  with(changes: readonly Omit<ValueRow, "seq">[]): ValueBook {
    return new ValueBook([...this.all, ...changes.map((c, index) => ({ ...c, seq: Number.MAX_SAFE_INTEGER - changes.length + index }))]);
  }

  /** Latest start date wins; on the same date, the change made last. null = "Not set". */
  at(key: ValueKey, subjectId: string | null, date: DateString): string | null {
    return this.list(key, subjectId).findLast((row) => row.startDate <= date)?.value ?? null;
  }

  number(key: ValueKey, subjectId: string | null, date: DateString): number | null {
    const value = this.at(key, subjectId, date);
    return value === null ? null : Number(value);
  }

  /** Something runs until it is stopped, so no row means active. */
  isActive(key: "active" | "itemActive", subjectId: string, date: DateString): boolean {
    return this.at(key, subjectId, date) !== "0";
  }

  /** The value once every planned change has started. */
  last(key: ValueKey, subjectId: string | null): string | null {
    return this.list(key, subjectId).at(-1)?.value ?? null;
  }

  /** The next change after a date that is really in force on its start date. */
  next(key: ValueKey, subjectId: string | null, after: DateString): ValueRow | null {
    const start = this.list(key, subjectId).find((row) => row.startDate > after)?.startDate;
    return start ? this.list(key, subjectId).findLast((row) => row.startDate === start)! : null;
  }

  firstDate(key: ValueKey): DateString | null {
    return this.all.filter((r) => r.key === key).map((r) => r.startDate).sort()[0] ?? null;
  }

  private list(key: ValueKey, subjectId: string | null): ValueRow[] {
    return this.rows.get(`${key}|${subjectId ?? ""}`) ?? [];
  }
}
