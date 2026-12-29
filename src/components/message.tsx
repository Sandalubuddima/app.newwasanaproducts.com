import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Empty, error and not-found states. */
export function Message({
  icon: Icon,
  title,
  children,
  as: Title = "p",
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  as?: "h1" | "p";
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <Icon aria-hidden className="size-9 text-muted-foreground" />
      <Title className="max-w-sm text-pretty font-medium">{title}</Title>
      {children}
    </div>
  );
}
