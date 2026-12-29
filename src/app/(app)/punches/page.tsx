import { PageHeader, Panel } from "@/components/page";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { getDeviceLinks, getEmployeeOptions, getFlagged, getUnmatched } from "@/server/queries";
import { requirePage } from "@/server/session";
import { colomboDate, colomboTime } from "@/services/time";
import { LinkDialog, ReviewButtons, UnlinkButton } from "./dialogs";

export default async function PunchesPage() {
  await requirePage("attendance:write");
  const [{ t, lang }, unmatched, flagged, links, employees] = await Promise.all([
    getI18n(),
    getUnmatched(),
    getFlagged(),
    getDeviceLinks(),
    getEmployeeOptions(),
  ]);
  // The year matters here: a reset clock often says 1970 or 2000.
  const day = (date: string) => `${shortDate(date, lang)} ${date.slice(0, 4)}`;
  const when = (value: Date) => `${day(colomboDate(value))} ${colomboTime(value)}`;

  return (
    <>
      <PageHeader title={t.checkPunches} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={t.unmatched}>
          <p className="text-sm text-muted-foreground">{unmatched.length ? t.unmatchedHelp : t.noUnmatched}</p>
          <ul className="divide-y">
            {unmatched.map((row) => (
              <li key={row.deviceUserId} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-xl font-semibold break-all">{row.deviceUserId}</p>
                  <p className="text-sm text-muted-foreground">
                    {t.punchCount}: {row.count} · {row.devices}
                    <br />
                    {t.lastSeen}: {when(row.last)}
                  </p>
                </div>
                <LinkDialog deviceUserId={row.deviceUserId} employees={employees} />
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title={t.flagged}>
          <p className="text-sm text-muted-foreground">{flagged.length ? t.flaggedHelp : t.noFlagged}</p>
          <ul className="divide-y">
            {flagged.map((group) => (
              <li key={group.key} className="grid gap-2 py-3">
                <div>
                  <p className="font-semibold">
                    {day(group.date)} · {t[`flag_${group.flag}`]}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {group.deviceName} · {t.punchCount}: {group.punches.length}
                  </p>
                </div>
                <ul className="max-h-60 overflow-y-auto text-sm">
                  {group.punches.map((punch) => (
                    <li key={punch.id} className="flex flex-wrap justify-between gap-x-3 py-1">
                      <span className="font-medium">
                        {colomboTime(punch.punchedAt)} {punch.who ?? `${t.unknownPerson} ${punch.deviceUserId}`}
                      </span>
                      <span className="text-muted-foreground">
                        {t.received}: {when(punch.receivedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
                <ReviewButtons punchIds={group.punches.map((p) => p.id)} />
              </li>
            ))}
          </ul>
        </Panel>

        {links.length > 0 && (
          <Panel title={t.linkedIds}>
            <ul className="divide-y">
              {links.map((link) => (
                <li key={link.deviceUserId} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 break-words">
                    <span className="font-semibold">{link.deviceUserId}</span> → {link.employee.employeeNo} {link.employee.name}
                  </span>
                  <UnlinkButton deviceUserId={link.deviceUserId} label={`${link.deviceUserId} → ${link.employee.name}`} />
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </>
  );
}
