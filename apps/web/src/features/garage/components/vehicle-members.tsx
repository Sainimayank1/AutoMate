import {
  canOnVehicle,
  manageableRoles,
  type MemberRole,
  type Vehicle,
  VEHICLE_ROLE_LABELS,
  type VehicleInvitation,
  type VehicleMember,
} from "@automate/shared";
import { CircleCheck, Clock, LogOut, Mail, UserMinus, UserPlus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { StatusBadge } from "@/components/common/status-badge";
import { ErrorState } from "@/components/feedback/error-state";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  InvitationLink,
  InviteMemberDialog,
} from "@/features/garage/components/invite-member-dialog";
import { RoleSelect } from "@/features/garage/components/role-select";
import { vehicleName } from "@/features/garage/constants";
import {
  useLeaveVehicle,
  useManageInvitation,
  useMembers,
  useRemoveMember,
  useSetMemberRole,
  useVehicleInvitations,
} from "@/features/garage/hooks/use-sharing";
import { roleOn } from "@/hooks/use-can";
import { formatDate, initials } from "@/utils/format";

/**
 * The vehicle page's Members tab: its people, and the invitations still open (Stitch "Vehicle
 * Members — Desktop / Mobile"). Leaving, which only a member sees, takes the place of the owner's
 * row actions.
 */
export function VehicleMembers({ vehicle }: { vehicle: Vehicle }) {
  const role = roleOn(vehicle);
  const mayInvite = canOnVehicle(role, "vehicle.members.invite");
  const members = useMembers(vehicle.id);
  const [inviting, setInviting] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="border-b">
          <CardTitle role="heading" aria-level={2}>
            Vehicle members
          </CardTitle>
          <CardDescription>People who can view or manage this vehicle</CardDescription>
          {mayInvite && !vehicle.archivedAt && (
            <CardAction>
              <Button size="sm" className="max-md:h-10" onClick={() => setInviting(true)}>
                <UserPlus data-icon="inline-start" />
                Invite
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {members.isPending ? (
            <Skeleton className="h-24" />
          ) : members.isError && !members.data ? (
            <ErrorState
              title="Couldn't load the members"
              error={members.error}
              onRetry={() => void members.refetch()}
            />
          ) : (
            <>
              <ul className="divide-y" aria-label="Members">
                {members.data.map((member) => (
                  <MemberRow key={member.userId} vehicle={vehicle} member={member} />
                ))}
              </ul>
              {members.data.length === 1 && mayInvite && (
                <p className="mt-3 border-t pt-4 text-sm text-muted-foreground">
                  Only you can see this vehicle. Invite family or a driver to record fuel, expenses
                  and trips with you.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {mayInvite && <PendingInvitations vehicle={vehicle} />}
      <InviteMemberDialog vehicle={vehicle} open={inviting} onOpenChange={setInviting} />
    </div>
  );
}

function MemberRow({ vehicle, member }: { vehicle: Vehicle; member: VehicleMember }) {
  const setRole = useSetMemberRole(vehicle.id);
  const remove = useRemoveMember(vehicle.id);
  const leave = useLeaveVehicle(vehicle.id);
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const roles = manageableRoles(roleOn(vehicle));
  const manageable = !member.you && roles.includes(member.role as MemberRole);
  const leaving = member.you && member.role !== "OWNER";
  const name = vehicleName(vehicle);

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0">
      <Avatar className="size-9">
        {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt="" />}
        <AvatarFallback>{initials(member.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 truncate text-sm font-medium">
            {member.name}
            {member.you && " (you)"}
          </p>
          {member.role !== "OWNER" && (
            <StatusBadge tone="success" icon={CircleCheck} label="Active" />
          )}
        </div>
        <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground tabular-nums">
          {member.email}
          {member.role !== "OWNER" && ` · Joined ${formatDate(member.joinedAt)}`}
        </p>
      </div>
      <div className="flex items-center gap-2 max-sm:w-full max-sm:pl-13">
        {manageable ? (
          <div className="w-36 max-sm:flex-1">
            <RoleSelect
              label={`Role of ${member.name}`}
              value={member.role as MemberRole}
              roles={roles}
              disabled={setRole.isPending}
              onChange={(role) =>
                setRole.mutate(
                  { userId: member.userId, role },
                  {
                    onSuccess: () =>
                      toast.success(`${member.name} is now ${VEHICLE_ROLE_LABELS[role]}.`),
                  },
                )
              }
            />
          </div>
        ) : (
          <Badge variant={member.role === "OWNER" ? "secondary" : "outline"}>
            {VEHICLE_ROLE_LABELS[member.role]}
          </Badge>
        )}
        {manageable && (
          <Button
            variant="outline"
            size="icon"
            className="max-md:size-10"
            aria-label={`Remove ${member.name}`}
            onClick={() => setConfirming(true)}
          >
            <UserMinus />
          </Button>
        )}
        {leaving && (
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            <LogOut data-icon="inline-start" />
            Leave
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={leaving ? `Leave ${name}?` : `Remove ${member.name}?`}
        description={
          leaving
            ? "You lose access straight away, and your reminders for it are deleted. The records you added stay with the vehicle."
            : `They lose access to ${name} straight away. The records they added stay, with their name.`
        }
        confirmLabel={leaving ? "Leave vehicle" : "Remove"}
        destructive
        onConfirm={async () => {
          if (leaving) {
            await leave.mutateAsync(member.userId);
            toast.success(`You left ${name}.`);
            void navigate("/garage");
          } else {
            await remove.mutateAsync(member.userId);
            toast.success(`${member.name} no longer has access.`);
          }
        }}
      />
    </li>
  );
}

function PendingInvitations({ vehicle }: { vehicle: Vehicle }) {
  const invitations = useVehicleInvitations(vehicle.id, true);
  const manage = useManageInvitation();
  const [resent, setResent] = useState<VehicleInvitation | null>(null);
  const roles = manageableRoles(roleOn(vehicle));
  const items = invitations.data ?? [];
  if (invitations.isError && !invitations.data) {
    return (
      <ErrorState
        title="Couldn't load the invitations"
        error={invitations.error}
        onRetry={() => void invitations.refetch()}
      />
    );
  }
  if (!items.length) return null;
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle role="heading" aria-level={2}>
          Pending invitations
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y" aria-label="Pending invitations">
          {items.map((item) => {
            const expired = item.status === "EXPIRED";
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-muted-foreground max-sm:hidden">
                  <Mail className="size-4" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                      {item.email}
                    </p>
                    <Badge variant="outline">{VEHICLE_ROLE_LABELS[item.role]}</Badge>
                    <StatusBadge
                      tone={expired ? "neutral" : "warning"}
                      icon={Clock}
                      label={expired ? "Expired" : "Waiting"}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Sent {formatDate(item.createdAt)} by {item.invitedBy} ·{" "}
                    {expired ? "Expired" : "Expires"} {formatDate(item.expiresAt)}
                  </p>
                </div>
                {roles.includes(item.role) && (
                  <div className="flex items-center gap-2 max-sm:w-full">
                    <Button
                      variant="outline"
                      size="sm"
                      className="max-md:h-10 max-sm:flex-1"
                      disabled={manage.isPending}
                      aria-label={`Resend the invitation to ${item.email}`}
                      onClick={() =>
                        manage.mutate({ id: item.id, action: "resend" }, { onSuccess: setResent })
                      }
                    >
                      Resend
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-muted-foreground max-md:h-10 max-sm:flex-1"
                      disabled={manage.isPending}
                      aria-label={`Revoke the invitation to ${item.email}`}
                      onClick={() =>
                        manage.mutate(
                          { id: item.id, action: "revoke" },
                          { onSuccess: () => toast.success("Invitation revoked.") },
                        )
                      }
                    >
                      Revoke
                    </Button>
                  </div>
                )}
                {resent?.id === item.id && resent.link && (
                  <div className="flex basis-full flex-col gap-2" role="status">
                    <p className="text-sm text-muted-foreground">
                      Sent again. The earlier link no longer works; this is the new one.
                    </p>
                    <InvitationLink link={resent.link} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
