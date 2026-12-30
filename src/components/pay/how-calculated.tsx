import type { Dictionary, Lang } from "@/i18n";
import { number } from "@/i18n/format";
import type { PersonDay, SectionDay } from "@/services/pay";
import { money, nameIn, signed } from "@/services/pay-text";
import { formatDuration } from "@/services/time";

/** Every step of one person's day in plain words, with the values that were used. */
export function HowCalculated({ person, day, t, lang }: { person: PersonDay; day: SectionDay; t: Dictionary; lang: Lang }) {
  const lines: { key: string; text: string; result: string }[] = person.steps.map((step, index) => {
    const key = String(index);
    switch (step.kind) {
      case "basic":
      case "dayPay": {
        const label = step.kind === "basic" ? t.basic : t.value_dayPay;
        const half = step.percent === null ? "" : ` × ${step.percent}% (${t.decision_HALF})`;
        return { key, text: `${label} ${money(step.amount)}${half}`, result: money(step.cents) };
      }
      case "hours":
        return {
          key,
          text: `${formatDuration(step.minutes)} ${t.hoursShort} ${t.step_after}, ${t.step_counted} ${formatDuration(step.counted)} × ${money(step.rate)}`,
          result: money(step.cents),
        };
      case "piece": {
        const item = day.lines.find((l) => l.itemId === step.itemId)!;
        const shared = step.workers > 1 ? ` = ${money(step.total)}, ${t.step_sharedBy} ${step.workers}` : "";
        return { key, text: `${nameIn(lang, item)}: ${number(step.quantity / 100)} × ${money(step.rate)}${shared}`, result: money(step.cents) };
      }
      case "decided":
        return { key, text: t.step_decided, result: money(step.cents) };
    }
  });
  if (person.share !== null && day.value !== null && day.target !== null && day.difference !== null) {
    lines.push({
      key: "share",
      text: `${t.share}: ${money(day.value)} − ${money(day.target)} = ${signed(day.difference)}, ${t.step_sharedBy} ${day.present} (${t[`option_${day.rules.split!}`]}), ${t.toRunning}`,
      result: signed(person.share),
    });
  }
  return (
    <div className="grid gap-1 text-sm">
      {lines.length > 0 && (
        <ul className="grid gap-1">
          {lines.map((line) => (
            <li key={line.key} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words text-muted-foreground tabular-nums">{line.text}</span>
              <span className="shrink-0 tabular-nums">{line.result}</span>
            </li>
          ))}
        </ul>
      )}
      <PersonNotes person={person} t={t} />
    </div>
  );
}

/** Decision, open questions and warnings. */
export function PersonNotes({ person, t }: { person: PersonDay; t: Dictionary }) {
  return (
    <>
      {person.issues.length > 0 && (
        <p>{person.issues.map((i) => (i.minutes ? `${t[`issue_${i.kind}`]}: ${i.minutes} ${t.minutesShort}` : t[`issue_${i.kind}`])).join(" · ")}</p>
      )}
      {person.decision && (
        <p className="break-words">
          {t.decision}: <b>{t[`decision_${person.decision.kind}`]}</b> – {person.decision.reason}
        </p>
      )}
      {person.warnings.map((w) => (
        <p key={w} className="font-medium text-destructive">
          {t[`warning_${w}`]}
        </p>
      ))}
    </>
  );
}
