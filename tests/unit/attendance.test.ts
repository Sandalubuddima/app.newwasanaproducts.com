import { describe, expect, it } from "vitest";
import { calculateDay, punchWindow, removeRepeats, type DayInput, type ShiftRule } from "@/services/attendance";
import { parseLocalDateTime } from "@/services/time";

const day: ShiftRule = {
  startMinute: 8 * 60,
  endMinute: 17 * 60,
  breakMinutes: 60,
  graceMinutes: 10,
  workingDays: [1, 2, 3, 4, 5, 6],
};
const night: ShiftRule = { ...day, startMinute: 20 * 60, endMinute: 5 * 60 };

const at = parseLocalDateTime;
const MONDAY = "2026-12-28";
const TUESDAY = "2026-12-29";

function calc(punches: string[], extra: Partial<DayInput> = {}) {
  return calculateDay({
    date: MONDAY,
    shift: day,
    isHoliday: false,
    punches: punches.map(at),
    now: at("2026-12-31T12:00"),
    ...extra,
  });
}

describe("normal day", () => {
  it("uses first punch as in and last as out, minus the break", () => {
    const r = calc([`${MONDAY}T12:00`, `${MONDAY}T07:55`, `${MONDAY}T17:00`, `${MONDAY}T12:40`]);
    expect(r).toMatchObject({
      status: "PRESENT",
      firstIn: at(`${MONDAY}T07:55`),
      lastOut: at(`${MONDAY}T17:00`),
      workedMinutes: 485,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      otMinutes: 0,
      final: true,
    });
  });

  it("reports early leave", () => {
    expect(calc([`${MONDAY}T08:00`, `${MONDAY}T15:30`]).earlyLeaveMinutes).toBe(90);
  });

  it("never returns negative worked time", () => {
    expect(calc([`${MONDAY}T08:00`, `${MONDAY}T08:30`]).workedMinutes).toBe(0);
  });
});

describe("late", () => {
  it("is not late up to the end of the grace time", () => {
    expect(calc([`${MONDAY}T08:10`, `${MONDAY}T17:00`]).lateMinutes).toBe(0);
  });
  it("counts from the shift start once grace has passed", () => {
    expect(calc([`${MONDAY}T08:11`, `${MONDAY}T17:00`]).lateMinutes).toBe(11);
  });
});

describe("OT", () => {
  it("counts minutes after the shift ends", () => {
    expect(calc([`${MONDAY}T08:00`, `${MONDAY}T19:15`]).otMinutes).toBe(135);
  });
  it("keeps OT past midnight on the day the shift started", () => {
    const punches = [`${MONDAY}T08:00`, `${TUESDAY}T01:00`];
    expect(calc(punches).otMinutes).toBe(480);
    expect(calc(punches, { date: TUESDAY }).status).toBe("ABSENT");
  });
  it("does not count early arrival as OT", () => {
    expect(calc([`${MONDAY}T06:30`, `${MONDAY}T17:00`]).otMinutes).toBe(0);
  });
  it("counts all worked time on an off day or a holiday, without late or early leave", () => {
    const sunday = "2026-12-27";
    expect(calc([`${sunday}T09:00`, `${sunday}T13:00`], { date: sunday })).toMatchObject({
      dayType: "OFF",
      otMinutes: 180,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
    });
    expect(calc([`${MONDAY}T09:00`, `${MONDAY}T13:00`], { isHoliday: true })).toMatchObject({
      dayType: "HOLIDAY",
      otMinutes: 180,
    });
  });
});

describe("shift across midnight", () => {
  it("puts the morning punch on the day the shift started", () => {
    const punches = [`${MONDAY}T20:20`, `${TUESDAY}T05:30`, `${TUESDAY}T19:55`, "2026-12-30T05:00"];
    expect(calc(punches, { shift: night })).toMatchObject({
      status: "PRESENT",
      firstIn: at(`${MONDAY}T20:20`),
      lastOut: at(`${TUESDAY}T05:30`),
      lateMinutes: 20,
      otMinutes: 30,
      workedMinutes: 490,
    });
    expect(calc(punches, { shift: night, date: TUESDAY })).toMatchObject({
      firstIn: at(`${TUESDAY}T19:55`),
      lateMinutes: 0,
      otMinutes: 0,
    });
  });

  it("is still in at 02:00", () => {
    const r = calc([`${MONDAY}T20:00`], { shift: night, now: at(`${TUESDAY}T02:00`) });
    expect(r).toMatchObject({ status: "IN", final: false });
  });

  it("does not lose or share punches when the shift changes from night to day", () => {
    const punches = [`${MONDAY}T20:00`, `${TUESDAY}T05:05`, `${TUESDAY}T07:58`, `${TUESDAY}T17:00`];
    expect(calc(punches, { shift: night, nextShift: day }).lastOut).toEqual(at(`${TUESDAY}T05:05`));
    expect(calc(punches, { date: TUESDAY, previousShift: night }).firstIn).toEqual(at(`${TUESDAY}T07:58`));
    expect(punchWindow(MONDAY, night, night, day).end).toEqual(punchWindow(TUESDAY, day, night, day).start);
  });
});

describe("missing out", () => {
  it("never guesses the out time", () => {
    expect(calc([`${MONDAY}T08:20`])).toMatchObject({
      status: "MISSING_OUT",
      firstIn: at(`${MONDAY}T08:20`),
      lastOut: null,
      workedMinutes: 0,
      otMinutes: 0,
      earlyLeaveMinutes: 0,
      lateMinutes: 20,
    });
  });
  it("is IN, not missing, while the day is still open", () => {
    expect(calc([`${MONDAY}T08:00`], { now: at(`${MONDAY}T18:00`) }).status).toBe("IN");
    expect(calc([`${MONDAY}T08:00`], { now: at(`${TUESDAY}T04:00`) }).status).toBe("MISSING_OUT");
  });
});

describe("repeated punch", () => {
  it("ignores repeats within 2 minutes", () => {
    const kept = removeRepeats(["2026-12-28T08:00", "2026-12-28T08:01", "2026-12-28T08:02", "2026-12-28T08:03"].map(at));
    expect(kept).toEqual([at("2026-12-28T08:00"), at("2026-12-28T08:03")]);
  });
  it("treats a double press as one punch, so the out is still missing", () => {
    expect(calc([`${MONDAY}T08:00`, `${MONDAY}T08:01`])).toMatchObject({ status: "MISSING_OUT", punchCount: 1 });
  });
});

describe("no punches", () => {
  it("is absent on a working day and off otherwise", () => {
    expect(calc([]).status).toBe("ABSENT");
    expect(calc([], { isHoliday: true }).status).toBe("OFF");
    expect(calc([], { date: "2026-12-27" }).status).toBe("OFF");
  });
  it("waits for the grace time before saying absent", () => {
    expect(calc([], { now: at(`${MONDAY}T08:10`) }).status).toBe("PENDING");
    expect(calc([], { now: at(`${MONDAY}T08:11`) }).status).toBe("ABSENT");
  });
});

describe("during the day", () => {
  it("shows someone back from lunch as in", () => {
    const punches = [`${MONDAY}T08:00`, `${MONDAY}T12:00`, `${MONDAY}T12:45`];
    expect(calc(punches, { now: at(`${MONDAY}T14:00`) }).status).toBe("IN");
    expect(calc(punches.slice(0, 2), { now: at(`${MONDAY}T12:30`) }).status).toBe("PRESENT");
  });
});

describe("manual correction", () => {
  it("replaces the times but not the punch count", () => {
    const r = calc([`${MONDAY}T08:30`], {
      correction: { inAt: at(`${MONDAY}T08:00`), outAt: at(`${MONDAY}T18:00`) },
    });
    expect(r).toMatchObject({ status: "PRESENT", corrected: true, lateMinutes: 0, otMinutes: 60, punchCount: 1 });
  });
  it("without an out time stays missing out", () => {
    const r = calc([`${MONDAY}T08:30`], { correction: { inAt: at(`${MONDAY}T08:00`), outAt: null } });
    expect(r.status).toBe("MISSING_OUT");
  });
});
