import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculateSectionDay, compareDays, multiplyDivide, raise, splitCents, type DayInput, type PersonInput, type Rules } from "@/services/pay";
import { isPeriodEnd, lastPeriodEnd, periodRange } from "@/services/pay-period";
import { parseMoney, parseValue, ValueBook } from "@/services/pay-values";
import { parseLocalDateTime } from "@/services/time";

const DATE = "2026-12-10";
const NONE: Rules = {
  method: "GROUP", split: null, shiftStart: null, shiftEnd: null, dayPay: null, hourlyRate: null,
  partHour: null, halfDay: null, late: null, minimumWage: null, normalHours: null,
};
const present = (inAt = "08:00", outAt: string | null = "17:00") => ({
  status: outAt ? ("PRESENT" as const) : ("MISSING_OUT" as const),
  firstIn: parseLocalDateTime(`${DATE}T${inAt}`),
  lastOut: outAt ? parseLocalDateTime(`${DATE}T${outAt}`) : null,
  lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 480,
});
const absent = { status: "ABSENT" as const, firstIn: null, lastOut: null, lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 0 };
const person = (n: number, over: Partial<PersonInput> = {}): PersonInput => ({
  employeeId: `p${n}`, employeeNo: `T${n}`, name: `Test ${n}`, basic: null, attendance: present(), decision: null, ...over,
});
const item = (itemId: string, rate: number | null) => ({ itemId, name: itemId, nameSi: null, unit: null, rate });
const calculate = (rules: Partial<Rules>, over: Partial<DayInput>) =>
  calculateSectionDay({ sectionId: "s", name: "S", nameSi: null, date: DATE, people: [], items: [], quantities: [], ...over, rules: { ...NONE, ...rules } });

const BASICS = [3500, 3500, 3500, 2000, 3500, 3000, 2000, 2000];
const crew = BASICS.map((basic, i) => person(i + 1, { basic: basic * 100 }));
const varieties = [item("amami", 4000), item("baby", 5000), item("special", 5000)];
const made = (amami: number, baby: number, special: number) => [
  { itemId: "amami", quantity: amami * 100, workers: [] },
  { itemId: "baby", quantity: baby * 100, workers: [] },
  { itemId: "special", quantity: special * 100, workers: [] },
];
const papadam = (split: Rules["split"], over: Partial<DayInput> = {}) =>
  calculate({ split }, { people: crew, items: varieties, quantities: made(202, 168, 114), ...over });
const shares = (day: ReturnType<typeof calculate>) => day.people.map((p) => p.share);
const sum = (values: (number | null)[]) => values.reduce<number>((n, v) => n + (v ?? 0), 0);

describe("group production", () => {
  it("matches the company's Excel example", () => {
    const day = papadam("EQUAL", { people: [...crew, person(9, { basic: 350000, attendance: absent })] });
    expect(day).toMatchObject({ target: 2300000, value: 2218000, difference: -82000, present: 8, ready: true });
    expect(shares(day)).toEqual([...Array(8).fill(-10250), null]);
    expect(day.people[8]).toMatchObject({ state: "ABSENT", pay: 0 });
    expect(day.people[0]).toMatchObject({ base: 350000, pay: 350000 });
  });

  it("splits in proportion to basic, exactly", () => {
    const day = papadam("PROPORTIONAL");
    expect(sum(shares(day))).toBe(-82000);
    expect(day.people[0].share).toBeLessThan(day.people[3].share!);
  });

  it("shares a plus day", () => {
    const day = papadam("EQUAL", { quantities: made(300, 168, 114) });
    expect(day.difference).toBe(310000);
    expect(sum(shares(day))).toBe(310000);
  });

  it("counts a typed zero as nothing made, and no entry as unknown", () => {
    expect(papadam("EQUAL", { quantities: made(0, 0, 0) })).toMatchObject({ value: 0, difference: -2300000, ready: true });
    expect(papadam("EQUAL", { quantities: [] })).toMatchObject({ value: null, difference: null, ready: false, problems: ["noProduction"] });
  });

  it("gives nobody anything when nobody was present", () => {
    const people = crew.map((p) => ({ ...p, attendance: absent }));
    expect(papadam("EQUAL", { people })).toMatchObject({ difference: null, ready: false, problems: ["nobodyPresent"] });
    expect(papadam("EQUAL", { people, quantities: [] })).toMatchObject({ empty: true, ready: false, problems: [] });
  });

  it("says Not set instead of guessing", () => {
    expect(papadam(null)).toMatchObject({ difference: -82000, ready: false, missing: [{ key: "split" }] });
    expect(shares(papadam(null))).toEqual(Array(8).fill(null));
    const noBasic = papadam("EQUAL", { people: [...crew, person(9)] });
    expect(noBasic).toMatchObject({ target: null, difference: null, ready: false, missing: [{ key: "basic", name: "Test 9" }] });
    const noRate = papadam("EQUAL", { items: [item("amami", null), ...varieties.slice(1)] });
    expect(noRate).toMatchObject({ value: null, difference: null, ready: false, missing: [{ key: "rate", name: "amami" }] });
  });

  it("waits for a decision and then uses it", () => {
    const missing = person(9, { basic: 100001, attendance: present("08:00", null) });
    expect(papadam("EQUAL", { people: [...crew, missing] })).toMatchObject({ target: null, ready: false });
    const decide = (kind: "FULL" | "HALF" | "NONE" | "AMOUNT", cents: number | null = null) => ({ ...missing, decision: { kind, cents, reason: "x" } });
    const withDecision = (p: PersonInput, halfDay: number | null = 50) =>
      calculate({ split: "EQUAL", halfDay }, { people: [...crew, p], items: varieties, quantities: made(202, 168, 114) });
    expect(withDecision(decide("FULL")).target).toBe(2400001);
    expect(withDecision(decide("HALF")).people[8].base).toBe(50001);
    expect(withDecision(decide("HALF"), null)).toMatchObject({ target: null, missing: [{ key: "halfDay" }] });
    expect(withDecision(decide("AMOUNT", 7700)).target).toBe(2307700);
    expect(withDecision(decide("NONE"))).toMatchObject({ target: 2300000, present: 8 });
    expect(withDecision(decide("NONE")).people[8].share).toBeNull();
  });
});

describe("piece rate", () => {
  const items = [item("bag", 25000), item("bundle", 3001)];
  it("pays quantity × rate and shares one quantity between several", () => {
    const day = calculate({ method: "PIECE" }, {
      people: [person(1), person(2), person(3), person(4, { attendance: absent })],
      items,
      quantities: [
        { itemId: "bag", quantity: 300, workers: ["p1"] },
        // Ticked in another order: the leftover cent still goes by employee number.
        { itemId: "bundle", quantity: 100, workers: ["p3", "p1", "p2"] },
      ],
    });
    expect(day.people.map((p) => p.pay)).toEqual([75000 + 1001, 1000, 1000, 0]);
    expect(day.ready).toBe(true);
  });

  it("is not decided by attendance, only warned about", () => {
    const day = calculate({ method: "PIECE" }, {
      people: [person(1, { attendance: absent }), person(2, { attendance: present("08:00", null) })],
      items,
      quantities: [{ itemId: "bag", quantity: 250, workers: ["p1"] }],
    });
    expect(day.people[0]).toMatchObject({ pay: 62500, warnings: ["quantityButAbsent"] });
    expect(day.people[1]).toMatchObject({ pay: 0, issues: [], warnings: ["noQuantity"] });
  });

  it("does not calculate without a rate or for someone in another section", () => {
    const quantities = [{ itemId: "bag", quantity: 100, workers: ["p1"] }];
    expect(calculate({ method: "PIECE" }, { people: [person(1)], items: [item("bag", null)], quantities })).toMatchObject({ ready: false, people: [{ pay: null }] });
    expect(calculate({ method: "PIECE" }, { people: [person(2)], items, quantities })).toMatchObject({ ready: false, problems: ["notInSection"] });
  });
});

describe("day pay", () => {
  const delivery: Partial<Rules> = { method: "HOURS", shiftStart: 450, shiftEnd: 990, dayPay: 200000, hourlyRate: 25000, partHour: 30 };
  const until = (out: string, rules = delivery, inAt = "07:30") => calculate(rules, { people: [person(1, { attendance: present(inAt, out) })] });

  it.each([
    ["16:30", 200000],
    ["16:59", 200000],
    ["17:00", 212500],
    ["17:30", 225000],
    ["18:29", 237500],
    ["18:30", 250000],
  ])("delivery until %s", (out, cents) => expect(until(out).people[0].pay).toBe(cents));

  it("follows the part-hour setting", () => {
    expect(until("18:29", { ...delivery, partHour: 60 }).people[0].hours).toBe(25000);
    expect(until("17:15", { ...delivery, partHour: 15 }).people[0].hours).toBe(18750);
    expect(until("17:15", { ...delivery, partHour: null })).toMatchObject({ ready: false, missing: [{ key: "partHour" }] });
  });

  it("keeps the hours apart from the day pay", () => {
    expect(until("18:30").people[0]).toMatchObject({ base: 200000, hours: 50000, piece: 0 });
  });

  it("lists late and early people instead of guessing", () => {
    expect(until("16:30", delivery, "07:31")).toMatchObject({ ready: false, people: [{ state: "DECIDE", pay: null, issues: [{ kind: "late", minutes: 1 }] }] });
    expect(until("16:20").people[0].issues).toEqual([{ kind: "early", minutes: 10 }]);
    expect(until("16:30", { ...delivery, late: 10 }, "07:40").people[0].pay).toBe(200000);
  });

  it("pays the shop a fixed day whatever the closing time", () => {
    const shop: Partial<Rules> = { method: "FIXED", shiftStart: 360, shiftEnd: 1080, dayPay: 150000 };
    expect(until("19:45", shop, "05:55").people[0]).toMatchObject({ pay: 150000, hours: 0 });
    expect(until("18:00", { ...shop, dayPay: null }, "06:00")).toMatchObject({ ready: false, missing: [{ key: "dayPay" }] });
    expect(until("18:00", { ...shop, shiftEnd: null }, "06:00")).toMatchObject({ ready: false, missing: [{ key: "shiftEnd" }] });
  });

  it("only warns below the minimum wage or above normal hours", () => {
    const rules = { ...delivery, minimumWage: 200001, normalHours: 479 };
    expect(until("16:30", rules).people[0]).toMatchObject({ pay: 200000, warnings: ["belowMinimum", "aboveHours"] });
  });

  it("names the settings that need confirming only when they matter", () => {
    expect(until("17:30").topics).toEqual([]);
    expect(until("17:10").topics).toEqual([{ topic: "partHour", itemId: null }]);
    expect(until("16:30", { ...delivery, late: 5 }, "07:32").topics).toEqual([{ topic: "late", itemId: null }]);
    expect(papadam("EQUAL").topics.map((t) => t.topic)).toEqual(expect.arrayContaining(["split", "settlement"]));
  });
});

describe("cents", () => {
  it("adds up exactly, with leftover cents in a fixed order", () => {
    expect(splitCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitCents(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(splitCents(101, [1, 1, 1])).toEqual([34, 34, 33]);
    expect(splitCents(0, [5, 1])).toEqual([0, 0]);
    expect(splitCents(10, [1, 2, 0])).toEqual([3, 7, 0]);
    for (const total of [1, -7, 99999, -8200013, 987654321]) {
      const parts = splitCents(total, BASICS.map((b) => b * 100));
      expect(sum(parts)).toBe(total);
    }
  });

  it("rounds half a cent up", () => {
    expect(multiplyDivide(150, 1, 100)).toBe(2);
    expect(multiplyDivide(149, 1, 100)).toBe(1);
    expect(multiplyDivide(9_999_999, 99_999_999, 100)).toBe(9999998900000);
  });

  it("raises by an amount or a percentage", () => {
    expect(raise(350000, { cents: 10000 })).toBe(360000);
    expect(raise(350000, { basisPoints: 750 })).toBe(376250);
  });

  it("finds whose amounts changed", () => {
    const [a, b] = [papadam("EQUAL"), papadam("EQUAL", { people: crew.slice(1) })];
    expect(compareDays(a, a)).toEqual([]);
    expect(compareDays(a, b)).toHaveLength(8);
    expect(compareDays(a, b)[0]).toMatchObject({ employeeId: "p1", after: { base: 0, share: 0 } });
  });
});

describe("dated values", () => {
  const row = (seq: number, value: string | null, startDate: string) => ({ seq, key: "rate", subjectId: "i", value, startDate });
  const book = new ValueBook([row(1, "100", "2026-12-01"), row(2, "300", "2026-12-20"), row(3, "200", "2026-12-10"), row(4, "250", "2026-12-10")]);

  it("uses the value valid on each day, and the last change on one date", () => {
    expect(["2026-11-30", "2026-12-01", "2026-12-09", "2026-12-10", "2026-12-19", "2026-12-20"].map((d) => book.number("rate", "i", d))).toEqual([null, 100, 100, 250, 250, 300]);
    expect(book.next("rate", "i", "2026-12-05")).toMatchObject({ value: "250", startDate: "2026-12-10" });
    expect(book.next("rate", "i", "2026-12-20")).toBeNull();
  });

  it("can try a change without keeping it", () => {
    const tried = book.with([{ key: "rate", subjectId: "i", value: "999", startDate: "2026-12-10" }]);
    expect(tried.number("rate", "i", "2026-12-11")).toBe(999);
    expect(tried.number("rate", "i", "2026-12-20")).toBe(300);
    expect(book.number("rate", "i", "2026-12-11")).toBe(250);
  });

  it("checks what is typed", () => {
    expect(["40", "40.5", "1,200.05", "0.01", "-1", "1.234", "abc", ""].map(parseMoney)).toEqual([4000, 4050, 120005, 1, null, null, null, null]);
    expect(parseValue("rate", "0")).toBeUndefined();
    expect(parseValue("rate", "")).toBeNull();
    expect(parseValue("method", "")).toBeUndefined();
    expect(parseValue("shiftStart", "07:30")).toBe("450");
    expect(parseValue("partHour", "25")).toBeUndefined();
    expect(parseValue("halfDay", "101")).toBeUndefined();
    expect(parseValue("split", "OTHER")).toBeUndefined();
  });

  it("knows weeks and months", () => {
    expect(periodRange("week", "2026-12-30")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(isPeriodEnd("WEEKLY", "2027-01-03")).toBe(true);
    expect(isPeriodEnd("MONTHLY", "2026-12-31")).toBe(true);
    expect(lastPeriodEnd("MONTHLY", "2026-12-30")).toBe("2026-11-30");
    expect(lastPeriodEnd("WEEKLY", "2026-12-30")).toBe("2026-12-27");
  });
});

describe("no pay values in the code", () => {
  const root = path.resolve(import.meta.dirname, "../../src");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const file = path.join(dir, name);
      if (name === "generated") return [];
      return statSync(file).isDirectory() ? walk(file) : /\.tsx?$/.test(name) ? [file] : [];
    });
  const files = walk(root).filter((f) => /pay|entry/i.test(path.relative(root, f)));
  const code = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

  it("calculates with nothing but unit conversions", () => {
    // 2: rounding half up; 60: minutes in an hour; 100: cents, hundredths, percent; 10,000: hundredths of a percent.
    const allowed = new Set(["0", "1", "2", "60", "100", "10_000"]);
    const numbers = code(path.join(root, "services/pay.ts")).match(/(?<![\w$.])\d[\d_.]*/g) ?? [];
    expect(numbers.filter((n) => !allowed.has(n))).toEqual([]);
  });

  it("has no starting amount, time, product or section name anywhere", () => {
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const text = code(file).replace(/(className|class)=("[^"]*"|\{[^}]*\})/g, "").replace(/cn\([^)]*\)/g, "");
      expect(text, file).not.toMatch(/Amami|\bBaby\b|\bSpecial\b|Papadam|Noodles|Flour|Delivery|start_/);
      expect(text, file).not.toMatch(/(?<![\w-])(2_?000|1_?500|1_?200|4000|5000|25000|3000|200000|150000|120000|250|450|990|360|1080)(?![\w-])/);
      expect(text, file).not.toMatch(/\b(07:30|16:30|06:00|18:00)\b/);
    }
  });
});
