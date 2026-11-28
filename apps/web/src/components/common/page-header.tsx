import { cn } from "cn";
import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  /** Page-level actions, e.g. "Add fuel entry". */
  actions?: ReactNode;
  className?: string;
};

export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div
      className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="font-heading text-2xl font-medium">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {/* Actions fill the row on phones: easier to reach, and no ragged right edge. */}
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:*:grow">{actions}</div>
      )}
    </div>
  );
}
