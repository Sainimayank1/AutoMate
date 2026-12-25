import {
  createTransferSchema,
  formatTransferCode,
  MEMBER_ROLES,
  type Vehicle,
  VEHICLE_ROLE_HINTS,
  VEHICLE_ROLE_LABELS,
  type VehicleTransfer,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Clock, Copy, FolderOutput, Info, KeyRound, Send, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { vehicleName } from "@/features/garage/constants";
import { useMembers } from "@/features/garage/hooks/use-sharing";
import {
  useOfferTransfer,
  useTransferAction,
  useTransfers,
} from "@/features/garage/hooks/use-transfers";
import { applyServerErrors } from "@/lib/forms";
import { formatDate, formatRegistration } from "@/utils/format";

const names = new Intl.ListFormat("en-IN");
const NO_ACCESS = "NONE";
const formSchema = createTransferSchema.pick({ email: true, keepMembers: true }).extend({
  keepAccessAs: z.enum([NO_ACCESS, ...MEMBER_ROLES]),
  understood: z.boolean().refine(Boolean, "Confirm that they take full control"),
});

/**
 * Stitch "Transfer Vehicle Dialog with Access — Desktop" / "Transfer Vehicle Sheet with Access —
 * Mobile": offer the vehicle, with all its records, to another account's email, saying what access
 * you and the people it's shared with keep. The API answers the same whether
 * or not the email has an account. After sending, the dialog shows the one-time code the buyer
 * needs to accept (to design in Stitch: the code step is not on the Stitch screens yet).
 */
export function TransferVehicleDialog({
  vehicle,
  open,
  onOpenChange,
}: {
  vehicle: Vehicle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const offer = useOfferTransfer();
  const [sent, setSent] = useState<VehicleTransfer | null>(null);
  const members = useMembers(vehicle.id, open && !!vehicle.access?.memberCount);
  const others = (members.data ?? []).filter((member) => member.role !== "OWNER");
  const form = useForm<z.input<typeof formSchema>, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: "", keepAccessAs: NO_ACCESS, keepMembers: false, understood: false },
  });
  const { isSubmitting, errors } = form.formState;
  const submit = form.handleSubmit(async ({ email, keepAccessAs, keepMembers }) => {
    try {
      setSent(
        await offer.mutateAsync({
          vehicleId: vehicle.id,
          email,
          keepMembers,
          keepAccessAs: keepAccessAs === NO_ACCESS ? null : keepAccessAs,
        }),
      );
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

  if (sent?.code) {
    const code = formatTransferCode(sent.code);
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(code);
        toast.success("Code copied.");
      } catch {
        toast.error("Couldn't copy. Select the code and copy it instead.");
      }
    };
    return (
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Transfer offer sent</DialogTitle>
            <DialogDescription>
              Give this code to {sent.otherParty.email} by phone or chat. They need it to accept,
              and it won't be shown again.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 p-4">
            <span className="flex items-center gap-3">
              <KeyRound className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="font-mono text-2xl font-medium tracking-widest tabular-nums select-all">
                {code}
              </span>
            </span>
            <Button variant="outline" onClick={() => void copy()}>
              <Copy data-icon="inline-start" />
              Copy
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => close(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Transfer vehicle</DialogTitle>
          <DialogDescription className="font-mono text-xs">
            {vehicleName(vehicle)} · {formatRegistration(vehicle.registrationNumber)}
          </DialogDescription>
        </DialogHeader>
        <form id="transfer-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <FormError message={errors.root?.server?.message} />
          <FormField
            control={form.control}
            name="email"
            label="New owner's account email"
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
            name="keepAccessAs"
            label="Your access after the transfer"
            render={(field) => (
              <>
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id={field.id} className="w-full data-[size=default]:h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ACCESS}>No access</SelectItem>
                    {MEMBER_ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {VEHICLE_ROLE_LABELS[role]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {field.value !== NO_ACCESS && (
                  <p className="text-xs text-muted-foreground">
                    {VEHICLE_ROLE_HINTS[field.value]}.
                  </p>
                )}
              </>
            )}
          />
          {others.length > 0 && (
            <Controller
              control={form.control}
              name="keepMembers"
              render={({ field }) => (
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3.5">
                  <div className="min-w-0">
                    <Label htmlFor="keep-members">Keep the other members</Label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {names.format(others.map((member) => member.name))}{" "}
                      {field.value ? "keep their roles" : "lose access"}
                    </p>
                  </div>
                  <Switch
                    id="keep-members"
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </div>
              )}
            />
          )}
          <ul className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3.5 text-xs text-muted-foreground">
            <li className="flex items-start gap-2">
              <FolderOutput className="mt-0.5 size-4 shrink-0" aria-hidden />
              Moves the vehicle, records, documents and history to the new owner once they accept.
            </li>
            <li className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              This moves the vehicle in AutoMate only. It doesn&apos;t transfer the RC.
            </li>
            <li className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
              We never say whether an AutoMate account exists for that email.
            </li>
            <li className="flex items-start gap-2">
              <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
              You'll get a one-time code to give them: they need it to accept.
            </li>
            <li className="flex items-start gap-2">
              <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
              The request expires in 7 days and you can cancel it until then.
            </li>
          </ul>
          <Controller
            control={form.control}
            name="understood"
            render={({ field, fieldState }) => (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    id="transfer-understood"
                    ref={field.ref}
                    checked={field.value}
                    onCheckedChange={(on) => field.onChange(on === true)}
                    aria-invalid={fieldState.invalid}
                    aria-describedby="transfer-understood-error"
                  />
                  <Label htmlFor="transfer-understood">
                    I understand the new owner takes full control
                  </Label>
                </div>
                <p id="transfer-understood-error" className="text-sm text-destructive">
                  {fieldState.error?.message}
                </p>
              </div>
            )}
          />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="transfer-form" disabled={isSubmitting}>
            {isSubmitting ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Send data-icon="inline-start" />
            )}
            Send transfer offer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The vehicle's open outgoing transfer, if any, with a way to withdraw it. */
export function PendingTransfer({ vehicle }: { vehicle: Vehicle }) {
  const outgoing = useTransfers("outgoing", vehicle.id);
  const action = useTransferAction();
  const pending = outgoing.data?.items.find((item) => item.status === "PENDING");
  if (!pending) return null;
  return (
    <Alert className="border-warning/40 bg-warning/10 text-warning">
      <Send />
      <AlertDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-warning">
        <span className="tabular-nums">
          Transfer to {pending.otherParty.email} waiting since {formatDate(pending.createdAt)}
        </span>
        <span aria-hidden>·</span>
        <Button
          variant="link"
          className="h-auto p-0 font-medium text-warning"
          disabled={action.isPending}
          onClick={() =>
            action.mutate(
              { id: pending.id, action: "cancel" },
              { onSuccess: () => toast.success("Transfer cancelled.") },
            )
          }
        >
          Cancel transfer
        </Button>
      </AlertDescription>
    </Alert>
  );
}
