import { cn } from "cn";
import { NavLink } from "react-router";

import { settingsGroups } from "@/features/settings/settings-catalog";

/**
 * The categories beside each Settings page on desktop (Stitch "Settings — Category — Desktop"):
 * Settings' own sub-navigation, as ten categories don't fit in tabs. Phones use the header's
 * back arrow to the overview instead.
 */
export function SettingsNav({ className }: { className?: string }) {
  return (
    <nav aria-label="Settings" className={cn("flex-col gap-4", className)}>
      {settingsGroups().map(({ group, categories }) => (
        <div key={group} role="group" aria-labelledby={`settings-nav-${group}`}>
          <p id={`settings-nav-${group}`} className="px-3 pb-1 text-xs text-muted-foreground">
            {group}
          </p>
          {categories.map(({ id, title, icon: Icon }) => (
            <NavLink
              key={id}
              to={`/settings/${id}`}
              className="group flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground"
            >
              <Icon className="size-4 shrink-0 group-aria-[current=page]:text-brand" aria-hidden />
              {title}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}
