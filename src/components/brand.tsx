import Image from "next/image";
import icon from "@/app/icon.svg";
import type { Dictionary } from "@/i18n";

export function Brand({ t }: { t: Dictionary }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Image src={icon} alt="" width={36} height={36} unoptimized className="shrink-0 rounded-lg ring-1 ring-white/30" />
      <span className="min-w-0 leading-tight">
        <span className="block text-sm leading-tight font-semibold sm:text-base lg:text-sm">{t.appName}</span>
        <span className="block text-xs opacity-80 max-sm:hidden">{t.appSubtitle}</span>
      </span>
    </span>
  );
}
