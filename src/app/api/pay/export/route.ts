import { dictionaryFor } from "@/i18n";
import { route } from "@/server/api";
import { ApiError } from "@/server/api-error";
import { getDaySheet } from "@/server/pay-queries";
import { toCsv } from "@/services/csv";
import { amount, nameIn } from "@/services/pay-text";
import { isDateString } from "@/services/time";

/** The day sheet as a spreadsheet: the same figures as on the page. */
export const GET = route("pay:view", null, async ({ request }) => {
  const query = new URL(request.url).searchParams;
  const date = query.get("date");
  const sectionId = query.get("section");
  if (!isDateString(date) || !sectionId) throw new ApiError("invalid", ["date"]);
  const sheet = await getDaySheet(sectionId, date);
  if (!sheet) throw new ApiError("notFound");

  const { t, lang } = dictionaryFor(/(?:^|; )lang=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1]);
  const { day, balance } = sheet;
  const group = day?.rules.method === "GROUP";
  const time = (value: string | null) => value?.slice(11) ?? "";
  const rows: (string | number | null)[][] = [
    [nameIn(lang, sheet.section), date, t[`day_${sheet.status}`]],
    [],
    [
      t.employeeNo, t.worker, t.in, t.out, t.payState,
      ...(group ? [t.basic, t.earnedBasic, t.share, t.runningBalance] : [t.part_base, t.part_hours, t.part_piece, t.total]),
    ],
    ...(day?.people ?? []).map((p) => {
      const known = p.pay !== null;
      return [
        p.employeeNo, p.name, time(p.inAt), time(p.outAt), t[`state_${p.state}`],
        ...(group
          ? [amount(p.basic), known ? amount(p.base) : "", amount(p.share), amount(balance.people[p.employeeId] ?? 0)]
          : known ? [amount(p.base), amount(p.hours), amount(p.piece), amount(p.pay)] : ["", "", "", ""]),
      ];
    }),
  ];
  if (day?.lines.length) {
    rows.push([], [t.item, t.unit, t.quantity, t.rate, t.value]);
    for (const l of day.lines) rows.push([nameIn(lang, l), l.unit, amount(l.quantity), amount(l.rate), amount(l.value)]);
  }
  if (group && day) {
    rows.push(
      [],
      [t.totalValue, amount(day.value)],
      [t.targetPay, amount(day.target)],
      [t.plusMinus, amount(day.difference)],
      [t.balanceBefore, amount(balance.before)],
      ...(balance.other ? [[t.otherEntries, amount(balance.other)]] : []),
      [t.balanceAfter, amount(balance.after)],
    );
  }
  const name = sheet.section.name.replace(/[^\w-]/g, "_");
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pay-${name}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
