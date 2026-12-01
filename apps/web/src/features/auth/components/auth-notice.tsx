import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type AuthNoticeProps = {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  /** Buttons and links under the text. */
  actions?: ReactNode;
  /** `destructive` for a dead link; everything else is quiet. */
  tone?: "default" | "destructive";
};

/** The state cards of the Stitch auth screens ("Check your email", "This link has expired"). */
export function AuthNotice({
  icon: Icon,
  title,
  children,
  actions,
  tone = "default",
}: AuthNoticeProps) {
  return (
    <section aria-live="polite" className="flex flex-col gap-3 rounded-lg border bg-card p-5">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-md",
            tone === "destructive"
              ? "bg-destructive/10 text-destructive"
              : "bg-elevated text-muted-foreground",
          )}
        >
          <Icon aria-hidden className="size-4.5" />
        </span>
        <h2 className="font-heading text-base font-medium">{title}</h2>
      </div>
      <p className="text-sm text-pretty text-muted-foreground">{children}</p>
      {actions && <div className="flex flex-wrap items-center gap-3 pt-1">{actions}</div>}
    </section>
  );
}
