import {
  type ConnectedApp,
  createServiceCredentialSchema,
  MCP_SCOPE_NAMES,
  MCP_SCOPES,
  type McpScope,
  type ServiceCredential,
} from "@automate/shared";
import { formatDistanceToNowStrict } from "date-fns";
import { Bot, Copy, KeyRound, Plug } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Pager } from "@/components/common/pager";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ScopeChecklist } from "@/features/settings/components/scope-checklist";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import {
  useConnectedApps,
  useConnectedAppsConfig,
  useCreateCredential,
  useDisconnectApp,
} from "@/features/settings/hooks/use-connected-apps";
import { formatDate } from "@/utils/format";

const copy = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copied.");
  } catch {
    toast.error("Couldn't copy. Select it and copy it instead.");
  }
};

/** Settings → Connected apps: the address to connect to, what has access, and service credentials. */
export function ConnectedApps() {
  const [page, setPage] = useState(1);
  const config = useConnectedAppsConfig();
  const apps = useConnectedApps(page);
  const disconnect = useDisconnectApp();
  const [leaving, setLeaving] = useState<ConnectedApp | null>(null);
  const [creating, setCreating] = useState(false);

  const failed = [config, apps].find((query) => query.isError && !query.data);
  if (failed) {
    return (
      <ErrorState
        title="Couldn't load your connected apps"
        error={failed.error!}
        onRetry={() => void failed.refetch()}
      />
    );
  }
  if (!config.data || !apps.data) return <Skeleton className="h-48 w-full" />;
  const { enabled, serverUrl } = config.data;

  return (
    <>
      <SettingsSection
        id="connect"
        title="Connect an app"
        description="Apps such as Claude can read your records and, if you allow it, add to them. Each one signs in here and asks you first."
      >
        <SettingRow
          title="Server address"
          description={
            enabled ? (
              <span className="font-mono break-all select-all">{serverUrl}</span>
            ) : (
              "Connecting apps is turned off on this server."
            )
          }
          control={
            enabled && (
              <Button variant="outline" onClick={() => void copy(serverUrl)}>
                <Copy data-icon="inline-start" />
                Copy address
              </Button>
            )
          }
        />
      </SettingsSection>

      <section id="access" aria-labelledby="access-title" className="flex flex-col gap-2">
        <h2 id="access-title" className="px-1 text-xs text-muted-foreground">
          What has access
        </h2>
        <Card className="gap-0 py-0">
          {apps.data.items.length ? (
            <ul className="flex flex-col divide-y">
              {apps.data.items.map((app) => (
                <AppRow key={app.id} app={app} onRemove={() => setLeaving(app)} />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={Plug}
              title="Nothing is connected"
              description="Apps you let in show up here, with what they may do and when they last used it."
            />
          )}
        </Card>
        {apps.data.meta.totalPages > 1 && (
          <Pager page={page} pageCount={apps.data.meta.totalPages} onPageChange={setPage} />
        )}
      </section>

      {enabled && (
        <SettingsSection id="credentials" title="Automations">
          <SettingRow
            title="Service credential"
            description="For your own scripts and servers, which can't sign in. It acts as you, within the permissions you give it, until it expires."
            control={
              <Button variant="outline" onClick={() => setCreating(true)}>
                Create credential
              </Button>
            }
          />
        </SettingsSection>
      )}

      {creating && <CredentialDialog onClose={() => setCreating(false)} />}
      <ConfirmDialog
        open={!!leaving}
        onOpenChange={(open) => !open && setLeaving(null)}
        title={`Remove ${leaving?.name ?? "this app"}?`}
        description="It loses access at once. What it already added or read stays as it is."
        confirmLabel="Remove access"
        destructive
        onConfirm={async () => {
          await disconnect.mutateAsync(leaving!.id);
          // The last one of a later page: back to a page that exists.
          if (apps.data.items.length === 1 && page > 1) setPage(page - 1);
        }}
      />
    </>
  );
}

function AppRow({ app, onRemove }: { app: ConnectedApp; onRemove: () => void }) {
  const Icon = app.kind === "SERVICE" ? KeyRound : Bot;
  const used = app.lastUsedAt
    ? `Last used ${formatDistanceToNowStrict(new Date(app.lastUsedAt), { addSuffix: true })}`
    : "Not used yet";
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">{app.name}</p>
          <p className="text-xs text-muted-foreground">
            {used} · connected {formatDate(app.createdAt)}
            {app.kind === "SERVICE" && ` · expires ${formatDate(app.expiresAt)}`}
          </p>
          <details className="mt-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1">
              {app.scopes.length === 1 ? "1 permission" : `${app.scopes.length} permissions`}
              {app.scopes.some((scope) => MCP_SCOPES[scope].write) ? ", can make changes" : ""}
            </summary>
            <ul className="list-disc pl-5">
              {app.scopes.map((scope) => (
                <li key={scope}>{MCP_SCOPES[scope].label}</li>
              ))}
            </ul>
          </details>
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="max-md:h-10"
        onClick={onRemove}
        aria-label={`Remove ${app.name}`}
      >
        Remove
      </Button>
    </li>
  );
}

const EXPIRY_DAYS = [30, 90, 180, 365] as const;

function CredentialDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateCredential();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<McpScope[]>([]);
  const [expiresInDays, setExpiresInDays] = useState<number>(90);
  const [errors, setErrors] = useState<{ name?: string; scopes?: string }>({});
  const [made, setMade] = useState<ServiceCredential | null>(null);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const parsed = createServiceCredentialSchema.safeParse({ name, scopes, expiresInDays });
    if (!parsed.success) {
      const problem = (field: string) =>
        parsed.error.issues.find((issue) => issue.path[0] === field)?.message;
      setErrors({ name: problem("name"), scopes: problem("scopes") });
      return;
    }
    setErrors({});
    try {
      setMade(await create.mutateAsync(parsed.data));
    } catch {
      // The mutation's toast says why; what was typed stays.
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        {made ? (
          <>
            <DialogHeader>
              <DialogTitle>Copy the secret now</DialogTitle>
              <DialogDescription>
                It isn&apos;t shown again. Keep it like a password: whoever has it can use{" "}
                {made.name}
                &apos;s permissions.
              </DialogDescription>
            </DialogHeader>
            <SecretField label="Client ID" value={made.id} />
            <SecretField label="Client secret" value={made.clientSecret} />
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>Create a service credential</DialogTitle>
              <DialogDescription>Give it only what the script needs.</DialogDescription>
            </DialogHeader>
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="credential-name">Name</FieldLabel>
              <Input
                id="credential-name"
                value={name}
                maxLength={60}
                placeholder="Home server"
                aria-invalid={!!errors.name}
                onChange={(event) => setName(event.target.value)}
              />
              {errors.name && <FieldError>{errors.name}</FieldError>}
            </Field>
            <div>
              <ScopeChecklist offered={MCP_SCOPE_NAMES} chosen={scopes} onChange={setScopes} />
              {errors.scopes && <FieldError>{errors.scopes}</FieldError>}
            </div>
            <Field>
              <FieldLabel htmlFor="credential-expiry">Expires after</FieldLabel>
              <Select
                value={String(expiresInDays)}
                onValueChange={(value) => setExpiresInDays(Number(value))}
              >
                <SelectTrigger id="credential-expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPIRY_DAYS.map((days) => (
                    <SelectItem key={days} value={String(days)}>
                      {days === 365 ? "1 year" : `${days} days`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending}>
                Create credential
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SecretField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <Input
        readOnly
        value={value}
        aria-label={label}
        className="h-10 font-mono text-xs"
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button
        variant="outline"
        className="h-10"
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={() => void copy(value)}
      >
        <Copy data-icon="inline-start" />
        Copy
      </Button>
    </div>
  );
}
