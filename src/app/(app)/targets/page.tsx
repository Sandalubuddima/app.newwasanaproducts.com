import { CircleCheck, CircleDashed, Target } from "lucide-react";
import { DateNav } from "@/components/date-nav";
import { DeleteButton } from "@/components/delete-button";
import { Message } from "@/components/message";
import { PageHeader, Panel, ProgressBar } from "@/components/page";
import { number, shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { getEmployeeOptions, getTargets } from "@/server/queries";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { overallProgress } from "@/services/targets";
import { colomboDate, isDateString } from "@/services/time";
import { ProductDialog, TargetDialog } from "./dialogs";

export default async function TargetsPage({ searchParams }: PageProps<"/targets">) {
  const user = await requirePage();
  const query = await searchParams;
  const date = isDateString(query.date) ? query.date : colomboDate(new Date());
  const [{ t, lang }, targets, products, allEmployees] = await Promise.all([
    getI18n(),
    getTargets(date),
    db.product.findMany({ select: { id: true, name: true, unit: true, active: true }, orderBy: { name: "asc" } }),
    getEmployeeOptions(),
  ]);
  const canEdit = can(user.role, "targets:write");
  const employees = allEmployees.filter((e) => e.active);
  const activeProducts = products.filter((p) => p.active);
  const ready = employees.length > 0 && activeProducts.length > 0;
  const completed = targets.filter((row) => row.progress.completed).length;
  const percent = overallProgress(targets);
  const options = { date, employees, products: activeProducts };

  return (
    <>
      <PageHeader title={t.targets}>{canEdit && ready && <TargetDialog {...options} />}</PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateNav kind="date" value={date} />
        <p className="font-medium">{shortDate(date, lang)}</p>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="grid min-w-0 gap-3 lg:col-span-2">
          {targets.length === 0 ? (
            <Panel>
              <Message icon={Target} title={ready ? t.noTargets : t.needProductFirst} />
            </Panel>
          ) : (
            <>
              <Panel>
                <p className="mb-2 flex items-baseline justify-between gap-3">
                  <span className="text-3xl font-semibold">{percent}%</span>
                  <span className="text-sm text-muted-foreground">
                    {completed} / {targets.length} {t.targetsDone}
                  </span>
                </p>
                <ProgressBar percent={percent} label={t.targets} />
              </Panel>
              <ul className="grid gap-3">
                {targets.map((row) => {
                  const Icon = row.progress.completed ? CircleCheck : CircleDashed;
                  return (
                    <li key={row.id} className="grid gap-3 rounded-xl border bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="font-semibold break-words">{row.employeeName}</h2>
                          <p className="text-sm text-muted-foreground">
                            {row.employeeNo} · {row.productName}
                          </p>
                        </div>
                        <span className="shrink-0 text-2xl font-semibold">{row.progress.percent}%</span>
                      </div>
                      <ProgressBar percent={row.progress.percent} label={`${row.employeeName}, ${row.productName}`} />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="tabular-nums">
                            {number(row.completed)} / {number(row.target)} {row.unit}
                          </p>
                          <p
                            className={cn(
                              "inline-flex items-center gap-1.5 text-sm font-medium",
                              row.progress.completed ? "text-[#0f6b3a]" : "text-muted-foreground",
                            )}
                          >
                            <Icon aria-hidden className="size-4" />
                            {row.progress.completed ? t.done : t.notDone}
                          </p>
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-1">
                            <TargetDialog target={row} {...options} />
                            <DeleteButton url={`/api/targets/${row.id}`} label={`${row.employeeName} · ${row.productName}`} />
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        <Panel title={t.products} action={canEdit && <ProductDialog />}>
          {products.length === 0 ? (
            <p className="text-muted-foreground">{t.noProducts}</p>
          ) : (
            <ul className="divide-y">
              {products.map((product) => (
                <li key={product.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{product.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {product.unit}
                      {!product.active && ` · ${t.inactive}`}
                    </span>
                  </span>
                  {canEdit && <ProductDialog product={product} />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
