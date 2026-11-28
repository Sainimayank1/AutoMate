import { cn } from "cn";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type StatCardProps = {
  label: string;
  /** Pre-formatted value, e.g. formatCurrency(total). */
  value: ReactNode;
  hint?: ReactNode;
  /** Makes the whole card a link to the module behind the number. */
  href?: string;
  loading?: boolean;
  className?: string;
};

export function StatCard({ label, value, hint, href, loading, className }: StatCardProps) {
  const card = (
    <Card
      className={cn(
        "h-full",
        href &&
          "transition-colors group-hover/stat:bg-muted/50 group-focus-visible/stat:ring-2 group-focus-visible/stat:ring-ring",
        className,
      )}
    >
      <CardContent className="flex flex-col gap-2">
        <div className="truncate text-sm text-muted-foreground">{label}</div>
        {loading ? (
          <Skeleton className="h-7 w-24" />
        ) : (
          <div className="font-heading text-xl font-medium tabular-nums md:text-2xl">{value}</div>
        )}
        {hint && !loading && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );

  return href ? (
    <Link to={href} className="group/stat rounded-xl outline-none">
      {card}
    </Link>
  ) : (
    card
  );
}
