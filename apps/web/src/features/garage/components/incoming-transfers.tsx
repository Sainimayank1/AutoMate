import { transferCodeSchema, VEHICLE_ROLE_LABELS, type VehicleTransfer } from "@automate/shared";
import { CircleAlert, Inbox } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useTransferAction, useTransfers } from "@/features/garage/hooks/use-transfers";
import { normalizeApiError } from "@/lib/api-error";
import { formatDate, formatRegistration } from "@/utils/format";

const COMES_WITH = ["Fill-ups", "Expenses", "Service records", "Documents", "Trips & files"];

/**
 * Stitch "Incoming Transfer — Desktop / Mobile": vehicles other accounts offered you, on top of
 * the Garage. Accepting moves the vehicle in and opens it; a refusal (say, the registration is
 * already yours) shows on the card. Accepting or declining needs the one-time code the sender was
 * given (to design in Stitch: the code field is not on the Stitch screens yet).
 */
export function IncomingTransfers() {
  const incoming = useTransfers("incoming");
  const open = (incoming.data?.items ?? []).filter((item) => item.status === "PENDING");
  if (!open.length) return null;
  return (
    <div className="flex flex-col gap-4">
      {open.map((transfer) => (
        <TransferCard key={transfer.id} transfer={transfer} />
      ))}
    </div>
  );
}

function TransferCard({ transfer }: { transfer: VehicleTransfer }) {
  const action = useTransferAction();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const act = async (kind: "accept" | "decline") => {
    setError(null);
    const parsed = transferCodeSchema.safeParse(code);
    if (!parsed.success) {
      setCodeError(parsed.error.issues[0]?.message ?? "Enter the code from the sender");
      return;
    }
    setCodeError(null);
    // Awaited, not mutate()'s callbacks: the refetch after success drops this card, and callbacks
    // of an unmounted caller never run, which lost the move to the vehicle now and then.
    try {
      const done = await action.mutateAsync({ id: transfer.id, action: kind, code: parsed.data });
      if (kind === "accept") {
        toast.success(`${transfer.vehicleName} is now in your garage.`);
        if (done.vehicleId) void navigate(`/garage/${done.vehicleId}`);
      } else {
        toast.success("Transfer declined.");
      }
    } catch (failure) {
      const problem = normalizeApiError(failure);
      if (problem.fieldErrors.code) setCodeError(problem.fieldErrors.code);
      else setError(problem.message);
    }
  };
  const sender = transfer.otherParty.name
    ? `${transfer.otherParty.name} (${transfer.otherParty.email})`
    : transfer.otherParty.email;
  const busy = action.isPending;

  return (
    <section
      aria-labelledby={`transfer-${transfer.id}`}
      className="flex flex-col gap-4 rounded-xl border border-primary/50 bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted text-primary">
            <Inbox className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <Badge variant="secondary" className="bg-warning/15 text-warning tabular-nums">
              Expires {formatDate(transfer.expiresAt)}
            </Badge>
            <h2
              id={`transfer-${transfer.id}`}
              className="mt-1.5 font-heading text-lg font-medium text-balance [overflow-wrap:anywhere]"
            >
              {sender} wants to move {transfer.vehicleName} ·{" "}
              {formatRegistration(transfer.registrationNumber)} to your garage
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Comes with fill-ups, expenses, service records, documents, trips and their files.
              {transfer.keepAccessAs &&
                ` ${transfer.otherParty.name ?? "The sender"} stays on as ${VEHICLE_ROLE_LABELS[transfer.keepAccessAs].toLowerCase()}.`}
              {transfer.membersKept > 0 &&
                ` ${transfer.membersKept === 1 ? "1 other member keeps" : `${transfer.membersKept} other members keep`} access.`}{" "}
              This moves it in AutoMate only, not the RC.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <Button variant="outline" disabled={busy} onClick={() => void act("decline")}>
            Decline
          </Button>
          <Button disabled={busy} onClick={() => void act("accept")}>
            {busy && action.variables?.action === "accept" && <Spinner data-icon="inline-start" />}
            Accept vehicle
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1.5 sm:max-w-xs">
        <Label htmlFor={`transfer-code-${transfer.id}`}>Code from the sender</Label>
        <Input
          id={`transfer-code-${transfer.id}`}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="h-10 font-mono uppercase tracking-wider"
          aria-invalid={!!codeError}
          aria-describedby={`transfer-code-${transfer.id}-hint`}
        />
        <p
          id={`transfer-code-${transfer.id}-hint`}
          className={codeError ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {codeError ?? `Ask ${transfer.otherParty.name ?? "the sender"} for the 8-character code.`}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2 border-t pt-3" aria-label="What comes with it">
        {COMES_WITH.map((item) => (
          <li key={item}>
            <Badge variant="outline">{item}</Badge>
          </li>
        ))}
      </ul>
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
