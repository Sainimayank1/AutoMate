import { VEHICLE_ROLE_HINTS, VEHICLE_ROLE_LABELS, type VehicleInvitation } from "@automate/shared";
import { CircleAlert, UserPlus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { PlateBadge } from "@/components/common/plate-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAnswerInvitation, useMyInvitations } from "@/features/garage/hooks/use-sharing";
import { normalizeApiError } from "@/lib/api-error";
import { formatDate } from "@/utils/format";

/** Vehicles others want to share with you, on top of the Garage. */
export function IncomingInvitations() {
  const { data } = useMyInvitations();
  if (!data?.length) return null;
  return (
    <div className="flex flex-col gap-4">
      {data.map((invitation) => (
        <InvitationCard key={invitation.id} invitation={invitation} />
      ))}
    </div>
  );
}

/** Stitch "Incoming Invitation — Desktop / Mobile": who, which vehicle, as what, and the answer. */
export function InvitationCard({ invitation }: { invitation: VehicleInvitation }) {
  const answer = useAnswerInvitation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const act = async (action: "accept" | "reject") => {
    setError(null);
    // Awaited: the refetch after success drops this card, and mutate()'s callbacks with it.
    try {
      await answer.mutateAsync({ id: invitation.id, action });
      toast.success(
        action === "accept"
          ? `${invitation.vehicleName} is now in your garage.`
          : "Invitation declined.",
      );
      void navigate(action === "accept" ? `/garage/${invitation.vehicleId}` : "/garage");
    } catch (failure) {
      setError(normalizeApiError(failure).message);
    }
  };
  const busy = answer.isPending;
  return (
    <section
      aria-labelledby={`invitation-${invitation.id}`}
      className="flex flex-col gap-4 rounded-xl border border-primary/50 bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 basis-64 items-start gap-3.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted text-primary">
            <UserPlus className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="bg-warning/15 text-warning tabular-nums">
                Expires {formatDate(invitation.expiresAt)}
              </Badge>
              <PlateBadge value={invitation.registrationNumber} />
            </div>
            <h2
              id={`invitation-${invitation.id}`}
              className="mt-1.5 font-heading text-lg font-medium text-balance [overflow-wrap:anywhere]"
            >
              {invitation.invitedBy} invited you to {invitation.vehicleName}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              As {VEHICLE_ROLE_LABELS[invitation.role].toLowerCase()}:{" "}
              {VEHICLE_ROLE_HINTS[invitation.role]}.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <Button variant="outline" disabled={busy} onClick={() => void act("reject")}>
            Decline
          </Button>
          <Button disabled={busy} onClick={() => void act("accept")}>
            {busy && answer.variables?.action === "accept" && <Spinner data-icon="inline-start" />}
            Accept invitation
          </Button>
        </div>
      </div>
      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
