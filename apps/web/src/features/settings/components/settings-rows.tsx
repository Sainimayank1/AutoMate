import { cn } from "cn";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { type ReactNode, useId } from "react";
import { Link } from "react-router";

import { Card } from "@/components/ui/card";

/**
 * A titled group of settings (Stitch "Settings — Category"): a small muted heading over one card
 * of rows. Without a title it is a card on its own (a master switch, a single link).
 */
export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={title ? headingId : undefined}
      className="flex flex-col gap-2"
    >
      {title && (
        <div className="flex flex-col gap-0.5 px-1">
          <h2 id={headingId} className="text-xs text-muted-foreground">
            {title}
          </h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}
      <Card className="gap-0 divide-y py-0">{children}</Card>
    </section>
  );
}

/**
 * One setting: its name and what it does on the left, its control on the right (below it when
 * the row is too narrow). `children` go underneath, for a setting with fields of its own.
 */
export function SettingRow({
  id,
  title,
  titleId,
  description,
  control,
  children,
}: {
  id?: string;
  title: ReactNode;
  titleId?: string;
  description?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div id={id} className="flex flex-col gap-3 px-4 py-3.5 outline-none sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56">
          <p id={titleId} className="text-sm font-medium">
            {title}
          </p>
          {description && <div className="text-xs text-muted-foreground">{description}</div>}
        </div>
        {control}
      </div>
      {children}
    </div>
  );
}

/** A row that opens another page: an optional icon tile, title, description and a chevron. */
export function SettingsLinkRow({
  id,
  to,
  title,
  description,
  icon: Icon,
  destructive,
}: {
  id?: string;
  to: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  destructive?: boolean;
}) {
  return (
    <Link
      id={id}
      to={to}
      className="flex items-center gap-4 px-4 py-3.5 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-5"
    >
      {Icon && (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-elevated text-muted-foreground">
          <Icon className="size-4" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-medium", destructive && "text-destructive")}>
          {title}
        </span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
