import type { VehicleInvitation } from "@automate/shared";
import { useQuery } from "@tanstack/react-query";
import { Link2Off } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { InvitationCard } from "@/features/garage/components/incoming-invitations";
import { sharingService } from "@/features/garage/services/sharing-service";
import { isRetryableError } from "@/lib/api-error";

const ENDED: Partial<Record<VehicleInvitation["status"], string>> = {
  ACCEPTED: "You've already accepted this invitation.",
  REJECTED: "You declined this invitation.",
  REVOKED: "This invitation was withdrawn.",
  EXPIRED: "This invitation has expired. Ask for a new one.",
};

/**
 * `/invitation#token=<secret>`: an emailed or copied invitation link, for the account it was sent
 * to. The secret stays after "#" (never sent as a URL) and leaves the address bar at once. Nothing
 * is accepted by opening it. An invalid or used link: Stitch
 * "Invitation Unavailable — Desktop / Mobile".
 */
export function Component() {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get("token") ?? "");
  useEffect(() => {
    if (location.hash) void navigate(location.pathname, { replace: true });
  }, [location.hash, location.pathname, navigate]);

  const invitation = useQuery({
    // No secret in the key: keys are logged and kept.
    queryKey: ["vehicle-sharing", "link"],
    queryFn: () => sharingService.lookup(token),
    enabled: !!token,
    gcTime: 0,
  });
  const ended = !token
    ? "Open the link from your invitation email again."
    : invitation.isError
      ? invitation.error.message
      : invitation.data && ENDED[invitation.data.status];

  return (
    <PageContainer>
      <PageHeader title="Vehicle invitation" />
      {invitation.isError && isRetryableError(invitation.error) ? (
        <ErrorState
          title="Couldn't open the invitation"
          error={invitation.error}
          onRetry={() => void invitation.refetch()}
        />
      ) : ended ? (
        <EmptyState
          className="mx-auto w-full max-w-lg rounded-xl border bg-card"
          icon={Link2Off}
          title="This invitation can't be used"
          description={ended}
          action={
            <Button asChild>
              <Link to="/garage">Go to your garage</Link>
            </Button>
          }
        />
      ) : invitation.data ? (
        <InvitationCard invitation={invitation.data} />
      ) : (
        <Skeleton className="h-36 rounded-xl" />
      )}
    </PageContainer>
  );
}
