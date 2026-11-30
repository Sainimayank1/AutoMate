import {
  createTransferSchema,
  formatTransferCode,
  type Vehicle,
  type VehicleTransfer,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Clock, Copy, KeyRound, Send, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { vehicleName } from "@/features/garage/constants";
import {
  useOfferTransfer,
  useTransferAction,
  useTransfers,
} from "@/features/garage/hooks/use-transfers";
import { applyServerErrors } from "@/lib/forms";
import { formatDate, formatRegistration } from "@/utils/format";

const emailSchema = createTransferSchema.pick({ email: true });

/**
 * Stitch "Transfer Vehicle Dialog — Desktop" / "Transfer Vehicle Sheet — Mobile": offer the
 * vehicle, with all its records, to another account's email. The API answers the same whether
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
  const form = useForm<z.input<typeof emailSchema>, unknown, z.output<typeof emailSchema>>({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "" },
  });
  const { isSubmitting, errors } = form.formState;
  const submit = form.handleSubmit(async ({ email }) => {
    try {
      setSent(await offer.mutateAsync({ vehicleId: vehicle.id, email }));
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
            <DialogTitle>Transfer request sent</DialogTitle>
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Transfer vehicle</DialogTitle>
          <DialogDescription className="font-mono text-xs">
            {vehicleName(vehicle)} · {formatRegistration(vehicle.registrationNumber)}
          </DialogDescription>
        </DialogHeader>
        <form id="transfer-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-pretty text-muted-foreground">
            The vehicle, with all its records, files, loans and trips, moves to another AutoMate
            account and leaves yours once they accept.
          </p>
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
          <ul className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3.5 text-xs text-muted-foreground">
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
            Send transfer request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The vehicle's open outgoing transfer, if any, with a way to withdraw it. */
export function PendingTransfer({ vehicle }: { vehicle: Vehicle }) {
  const outgoing = useTransfers("outgoing");
  const action = useTransferAction();
  const pending = outgoing.data?.items.find(
    (item) => item.status === "PENDING" && item.registrationNumber === vehicle.registrationNumber,
  );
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
