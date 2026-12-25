import {
  createInvitationSchema,
  INVITATION_EXPIRY_DAYS,
  manageableRoles,
  type MemberRole,
  type Vehicle,
  VEHICLE_ROLE_HINTS,
  VEHICLE_ROLE_LABELS,
  type VehicleInvitation,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, Clock, Copy, Send } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { RoleSelect } from "@/features/garage/components/role-select";
import { vehicleName } from "@/features/garage/constants";
import { useInvite } from "@/features/garage/hooks/use-sharing";
import { roleOn } from "@/hooks/use-can";
import { applyServerErrors } from "@/lib/forms";

type Values = z.input<typeof createInvitationSchema>;

/**
 * Invite someone by email with a role. The API answers the same whether or not the email has an
 * account. Stitch "Invite Member Dialog — Desktop" / "Invite Member Sheet — Mobile", then
 * "Invitation Sent Dialog / Sheet". A dialog on phones too, like the app's other forms.
 */
export function InviteMemberDialog({
  vehicle,
  open,
  onOpenChange,
}: {
  vehicle: Vehicle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const invite = useInvite(vehicle.id);
  const [sent, setSent] = useState<VehicleInvitation | null>(null);
  const form = useForm<Values, unknown, z.output<typeof createInvitationSchema>>({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: { email: "", role: "DRIVER" },
  });
  const { isSubmitting, errors } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      setSent(await invite.mutateAsync(values));
      form.reset();
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  const close = (next: boolean) => {
    if (isSubmitting) return;
    if (!next) setSent(null);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        {sent?.link ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CircleCheck className="size-5 text-success" aria-hidden />
                Invitation sent
              </DialogTitle>
              <DialogDescription>
                {sent.email} can join as {VEHICLE_ROLE_LABELS[sent.role].toLowerCase()} for{" "}
                {INVITATION_EXPIRY_DAYS} days. You can also give them this link. It only works for
                that email and won&apos;t be shown again.
              </DialogDescription>
            </DialogHeader>
            <InvitationLink link={sent.link} />
            <DialogFooter>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Invite to {vehicleName(vehicle)}</DialogTitle>
              <DialogDescription>
                They see this vehicle only, never the rest of your garage.
              </DialogDescription>
            </DialogHeader>
            <form id="invite-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
              <FormError message={errors.root?.server?.message} />
              <FormField
                control={form.control}
                name="email"
                label="Their account email"
                render={(field) => (
                  <Input
                    {...field}
                    type="email"
                    autoComplete="off"
                    placeholder="priya@example.com"
                    className="h-10"
                  />
                )}
              />
              <FormField
                control={form.control}
                name="role"
                label="Role"
                render={(field) => (
                  <>
                    <RoleSelect
                      id={field.id}
                      value={field.value}
                      onChange={field.onChange}
                      roles={manageableRoles(roleOn(vehicle))}
                    />
                    <p className="text-sm text-muted-foreground">
                      {VEHICLE_ROLE_HINTS[field.value as MemberRole]}.
                    </p>
                  </>
                )}
              />
              <p className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                <Clock className="size-4 shrink-0" aria-hidden />
                The invitation works for {INVITATION_EXPIRY_DAYS} days
              </p>
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => close(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" form="invite-form" disabled={isSubmitting}>
                {isSubmitting ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Send data-icon="inline-start" />
                )}
                Send invitation
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function InvitationLink({ link }: { link: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it instead.");
    }
  };
  return (
    <div className="flex items-center gap-2">
      <Input
        readOnly
        value={link}
        aria-label="Invitation link"
        onFocus={(event) => event.target.select()}
        className="h-10 font-mono text-xs"
      />
      <Button variant="outline" className="h-10" onClick={() => void copy()}>
        <Copy data-icon="inline-start" />
        Copy
      </Button>
    </div>
  );
}
