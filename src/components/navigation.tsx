"use client";

import {
  CalendarClock,
  CircleUser,
  ClipboardCheck,
  ClipboardList,
  Ellipsis,
  Fingerprint,
  History,
  LayoutDashboard,
  Settings2,
  SquarePen,
  Target,
  UserCog,
  Users,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Dictionary } from "@/i18n";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { can, type Permission, type Role } from "@/services/permissions";

type Item = { href: string; label: keyof Dictionary; short?: keyof Dictionary; icon: LucideIcon; needs?: Permission };

const MAIN: Item[] = [
  { href: "/", label: "dashboard", short: "home", icon: LayoutDashboard },
  { href: "/attendance", label: "attendance", icon: ClipboardCheck },
  { href: "/entry", label: "dailyEntry", short: "dailyEntryShort", icon: SquarePen, needs: "production:write" },
  { href: "/employees", label: "employees", short: "employeesShort", icon: Users },
];
const PAY: Item = { href: "/pay", label: "pay", icon: WalletCards, needs: "pay:view" };
const REST: Item[] = [
  { href: "/pay-settings", label: "paySettings", icon: Settings2, needs: "pay:manage" },
  { href: "/targets", label: "targets", icon: Target },
  { href: "/shifts", label: "shiftsHolidays", icon: CalendarClock },
  { href: "/punches", label: "checkPunches", icon: ClipboardList, needs: "attendance:write" },
  { href: "/devices", label: "devices", icon: Fingerprint, needs: "devices:manage" },
  { href: "/users", label: "users", icon: UserCog, needs: "users:manage" },
  { href: "/audit", label: "auditLog", icon: History, needs: "audit:view" },
  { href: "/account", label: "account", icon: CircleUser },
];
const MORE: Item = { href: "/more", label: "more", icon: Ellipsis };

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
const allowed = (role: Role) => (item: Item) => !item.needs || can(role, item.needs);

/** Five places fit at the bottom of a phone. Whoever enters production gets that; the accountant gets pay there. */
const enters = (role: Role) => can(role, "production:write");
const mainFor = (role: Role) => (enters(role) ? MAIN : [...MAIN.slice(0, 2), PAY, ...MAIN.slice(3)]);
const restFor = (role: Role) => (enters(role) ? [PAY, ...REST] : REST).filter(allowed(role));

export function Sidebar({ role }: { role: Role }) {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <nav className="grid gap-1">
      {[...mainFor(role), ...restFor(role)].map(({ href, label, icon: Icon }) => {
        const active = isActive(path, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-12 items-center gap-3 rounded-lg px-3 font-medium text-white/85 outline-none hover:bg-white/10 focus-visible:ring-3 focus-visible:ring-accent",
              active && "bg-accent text-accent-foreground hover:bg-accent",
            )}
          >
            <Icon aria-hidden className="size-5 shrink-0" />
            {t[label]}
          </Link>
        );
      })}
    </nav>
  );
}

export function BottomNav({ role }: { role: Role }) {
  const { t } = useI18n();
  const path = usePathname();
  const inMore = [MORE, ...restFor(role)].some((item) => isActive(path, item.href));
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
      {[...mainFor(role), MORE].map((item) => {
        const active = item === MORE ? inMore : isActive(path, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 text-xs text-muted-foreground outline-none focus-visible:bg-muted",
              active && "font-semibold text-primary",
            )}
          >
            <span className={cn("rounded-full px-4 py-1", active && "bg-accent text-accent-foreground")}>
              <Icon aria-hidden className="size-5" />
            </span>
            <span className="max-w-full truncate px-0.5">{t[item.short ?? item.label]}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function MoreLinks({ role }: { role: Role }) {
  const { t } = useI18n();
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {restFor(role).map(({ href, label, icon: Icon }) => (
        <li key={href}>
          <Link href={href} className="flex min-h-14 items-center gap-3 px-4 font-medium">
            <Icon aria-hidden className="size-5 text-primary" />
            {t[label]}
          </Link>
        </li>
      ))}
    </ul>
  );
}
