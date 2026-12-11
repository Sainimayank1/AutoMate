import { ChevronRight, Search, SearchX, X } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { SettingsLinkRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { searchSettings, settingHref, settingsGroups } from "@/features/settings/settings-catalog";
import { useSessionStore } from "@/stores/session-store";
import { initials } from "@/utils/format";

/**
 * `/settings` (Stitch "Settings — Overview" and "Settings — Search", desktop and mobile): a search
 * field, the account, then the categories in three groups, each opening its own page. Typing
 * replaces them with the matching settings, grouped by category; each opens its page scrolled to
 * the setting. Only the settings catalogue is searched, never the user's data. The query is kept
 * in `?q=`, so Back returns to the results. Keyboard: ↓ from the field moves into the results,
 * ↑/↓ between them, Enter in the field opens the first, Escape clears. Deviation: icons in
 * neutral tiles (Night dash keeps the accent for the active nav icon).
 */
export function Component() {
  const user = useSessionStore((state) => state.session?.user);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const results = useRef<HTMLDivElement>(null);
  const query = params.get("q") ?? "";
  const typed = query.trim();
  const matches = typed ? searchSettings(typed) : [];
  const count = matches.reduce((total, group) => total + group.settings.length, 0);
  if (!user) return null;

  const setQuery = (value: string) => setParams(value ? { q: value } : {}, { replace: true });
  const links = () => [...(results.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])];
  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && links().length) {
      event.preventDefault();
      links()[0]!.focus();
    } else if (event.key === "Enter" && matches.length) {
      const { category, settings } = matches[0]!;
      void navigate(settingHref(category, settings[0]!));
    } else if (event.key === "Escape" && query) {
      event.preventDefault();
      setQuery("");
    }
  };
  const onResultsKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const all = links();
    const at = all.indexOf(document.activeElement as HTMLAnchorElement);
    if (at < 0) return;
    event.preventDefault();
    const next = at + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0) document.getElementById("settings-search")?.focus();
    else all[Math.min(next, all.length - 1)]!.focus();
  };

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Settings"
        description="Your account, preferences, notifications and data"
      />
      <InputGroup className="h-10">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          id="settings-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onFieldKey}
          placeholder="Search settings"
          aria-label="Search settings"
          aria-describedby="settings-search-count"
          autoComplete="off"
          className="[&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")}>
              <X />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      <p id="settings-search-count" role="status" className="sr-only">
        {typed ? `${count} ${count === 1 ? "setting" : "settings"} found` : ""}
      </p>

      {typed ? (
        matches.length ? (
          <div ref={results} onKeyDown={onResultsKey} className="flex flex-col gap-6">
            {matches.map(({ category, settings }) => (
              <SettingsSection key={category.id} title={category.title}>
                {settings.map((setting) => (
                  <SettingsLinkRow
                    key={setting.title}
                    to={settingHref(category, setting)}
                    title={setting.title}
                    description={setting.description}
                  />
                ))}
              </SettingsSection>
            ))}
          </div>
        ) : (
          <Card>
            <EmptyState
              icon={SearchX}
              title={`No settings match “${typed}”`}
              description="Try a word like currency, password or reminders"
            />
          </Card>
        )
      ) : (
        <>
          <Card className="gap-0 py-0">
            <Link
              to="/settings/account"
              className="flex items-center gap-4 px-4 py-3.5 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-5"
            >
              <Avatar className="size-11">
                {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
                <AvatarFallback className="border border-primary/25 bg-primary/15 text-primary">
                  {initials(user.name)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{user.name}</span>
                <span className="block truncate text-sm text-muted-foreground">{user.email}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </Card>
          {settingsGroups().map(({ group, categories }) => (
            <SettingsSection key={group} title={group}>
              {categories.map(({ id, title, description, icon }) => (
                <SettingsLinkRow
                  key={id}
                  to={`/settings/${id}`}
                  title={title}
                  description={description}
                  icon={icon}
                />
              ))}
            </SettingsSection>
          ))}
        </>
      )}
    </PageContainer>
  );
}
