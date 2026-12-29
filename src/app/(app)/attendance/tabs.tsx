import Link from "next/link";
import type { Dictionary } from "@/i18n";
import { cn } from "@/lib/utils";

export function AttendanceTabs({ active, t }: { active: "day" | "employee"; t: Dictionary }) {
  const tabs = [
    { key: "day", href: "/attendance", label: t.byDay },
    { key: "employee", href: "/attendance/employee", label: t.byEmployee },
  ];
  return (
    <nav className="mb-4 flex gap-1 border-b print:hidden">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === active ? "page" : undefined}
          className={cn(
            "flex min-h-11 items-center border-b-3 border-transparent px-4 font-medium text-muted-foreground",
            tab.key === active && "border-accent text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
