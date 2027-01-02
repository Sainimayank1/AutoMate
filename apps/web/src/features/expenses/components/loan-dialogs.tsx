import {
  loanExtraPaymentSchema,
  type LoanExtraPaymentValues,
  loanStatementSchema,
  type LoanStatementValues,
  PaymentMethod,
  PrepaymentEffect,
  updateVehicleLoanSchema,
  type UpdateVehicleLoanValues,
  type VehicleLoan,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { format, parseISO } from "date-fns";
import type { ReactNode } from "react";
import { type Control, type FieldValues, type Path, type Resolver, useForm } from "react-hook-form";

import { DatePicker } from "@/components/common/date-picker";
import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { MoneyInput } from "@/components/common/money-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  useAddExtraPayment,
  useAddLoanStatement,
  useUpdateLoan,
} from "@/features/expenses/hooks/use-recurring";
import { PAYMENT_METHOD_LABELS } from "@/features/fuel/constants";
import { applyServerErrors } from "@/lib/forms";
import { accountToday } from "@/utils/account-time";
import { formatCurrency } from "@/utils/format";

type DialogProps = { loan: VehicleLoan; open: boolean; onOpenChange: (open: boolean) => void };

function LoanDialog({
  open,
  onOpenChange,
  title,
  description,
  saveLabel,
  busy,
  error,
  onSubmit,
  children,
}: Omit<DialogProps, "loan"> & {
  title: string;
  description: string;
  saveLabel: string;
  busy: boolean;
  error?: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          id="loan-dialog-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          className="flex flex-col gap-4"
        >
          <FormError message={error} />
          {children}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="loan-dialog-form" disabled={busy}>
            {busy && <Spinner data-icon="inline-start" />}
            {saveLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DateField<T extends FieldValues>({
  control,
  name,
  label,
  pastOnly = false,
}: {
  control: Control<T>;
  name: Path<T>;
  label: string;
  pastOnly?: boolean;
}) {
  return (
    <FormField
      control={control}
      name={name}
      label={label}
      render={(field) => (
        <DatePicker
          ref={field.ref}
          id={field.id}
          aria-invalid={field["aria-invalid"]}
          value={field.value ? parseISO(field.value as string) : undefined}
          onChange={(date) => field.onChange(date ? format(date, "yyyy-MM-dd") : "")}
          disabledDates={pastOnly ? { after: parseISO(accountToday()) } : undefined}
        />
      )}
    />
  );
}

type ExtraForm = {
  amount: string;
  date: string;
  chargesAmount: string;
  paymentMethod: PaymentMethod | "";
  notes: string;
};

/** Extra principal already paid: it's saved as a Finance expense tagged with the loan. */
export function ExtraPaymentDialog({ loan, open, onOpenChange }: DialogProps) {
  const add = useAddExtraPayment(loan.id);
  const blank: ExtraForm = {
    amount: "",
    date: accountToday(),
    chargesAmount: "",
    paymentMethod: "",
    notes: "",
  };
  const form = useForm<ExtraForm, unknown, LoanExtraPaymentValues>({
    resolver: zodResolver(loanExtraPaymentSchema) as unknown as Resolver<
      ExtraForm,
      unknown,
      LoanExtraPaymentValues
    >,
    defaultValues: blank,
  });
  const { isSubmitting, errors } = form.formState;
  const control = form.control as unknown as Control<ExtraForm>;
  const submit = form.handleSubmit(async (values) => {
    try {
      await add.mutateAsync(values);
      form.reset(blank);
      onOpenChange(false);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  return (
    <LoanDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Record extra payment"
      description={`Goes straight to the principal. ${formatCurrency(loan.outstanding)} is outstanding; then ${
        loan.prepaymentEffect === PrepaymentEffect.REDUCE_EMI
          ? "your EMI drops and the end date stays"
          : "your EMI stays and the loan ends sooner"
      }.`}
      saveLabel="Record payment"
      busy={isSubmitting}
      error={errors.root?.server?.message}
      onSubmit={() => void submit()}
    >
      <FormField
        control={control}
        name="amount"
        label="Extra towards principal"
        render={(field) => <MoneyInput {...field} placeholder="10000" />}
      />
      <DateField control={control} name="date" label="Paid on" pastOnly />
      <FormField
        control={control}
        name="chargesAmount"
        label="Prepayment fee"
        optional
        description="If your lender charged one on top; a cost, not principal"
        render={(field) => <MoneyInput {...field} placeholder="0" />}
      />
      <FormField
        control={control}
        name="paymentMethod"
        label="Payment method"
        optional
        render={(field) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger id={field.id} ref={field.ref} className="h-10 w-full">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {Object.values(PaymentMethod).map((method) => (
                <SelectItem key={method} value={method}>
                  {PAYMENT_METHOD_LABELS[method]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FormField
        control={control}
        name="notes"
        label="Notes"
        optional
        render={(field) => <Textarea {...field} rows={2} />}
      />
    </LoanDialog>
  );
}

type PlanForm = { extraMonthly: string; extraFrom: string };
const planSchema = updateVehicleLoanSchema.pick({ extraMonthly: true, extraFrom: true });

/** An extra the owner means to pay with every EMI. It counts only once it's recorded. */
export function PlannedExtraDialog({ loan, open, onOpenChange }: DialogProps) {
  const update = useUpdateLoan(loan.id);
  const form = useForm<PlanForm, unknown, UpdateVehicleLoanValues>({
    resolver: zodResolver(planSchema) as unknown as Resolver<
      PlanForm,
      unknown,
      UpdateVehicleLoanValues
    >,
    values: {
      extraMonthly: loan.extraMonthly?.replace(/\.00$/, "") ?? "",
      extraFrom: loan.extraFrom ?? accountToday(),
    },
  });
  const { isSubmitting, errors } = form.formState;
  const control = form.control as unknown as Control<PlanForm>;
  const submit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      onOpenChange(false);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  return (
    <LoanDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Plan a monthly extra"
      description="It's filled in when you record each EMI, for you to confirm. Until then it isn't a payment."
      saveLabel="Save plan"
      busy={isSubmitting}
      error={errors.root?.server?.message}
      onSubmit={() => void submit()}
    >
      <FormField
        control={control}
        name="extraMonthly"
        label="Extra with each EMI"
        render={(field) => <MoneyInput {...field} placeholder="2000" />}
      />
      <DateField control={control} name="extraFrom" label="From" />
    </LoanDialog>
  );
}

type StatementForm = { date: string; outstanding: string; emi: string };

/** The bank's own figure: the plan carries on from it, and no recorded payment changes. */
export function BankBalanceDialog({ loan, open, onOpenChange }: DialogProps) {
  const add = useAddLoanStatement(loan.id);
  const blank: StatementForm = { date: accountToday(), outstanding: "", emi: "" };
  const form = useForm<StatementForm, unknown, LoanStatementValues>({
    resolver: zodResolver(loanStatementSchema) as unknown as Resolver<
      StatementForm,
      unknown,
      LoanStatementValues
    >,
    defaultValues: blank,
  });
  const { isSubmitting, errors } = form.formState;
  const control = form.control as unknown as Control<StatementForm>;
  const submit = form.handleSubmit(async (values) => {
    try {
      await add.mutateAsync(values);
      form.reset(blank);
      onOpenChange(false);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  return (
    <LoanDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Match your bank"
      description="Enter the outstanding principal from your loan statement. The plan carries on from it; your recorded payments stay as they are."
      saveLabel="Save balance"
      busy={isSubmitting}
      error={errors.root?.server?.message}
      onSubmit={() => void submit()}
    >
      <DateField control={control} name="date" label="Statement date" pastOnly />
      <FormField
        control={control}
        name="outstanding"
        label="Outstanding principal"
        description={`AutoMate has ${formatCurrency(loan.outstanding)} today`}
        render={(field) => <MoneyInput {...field} placeholder="563204" />}
      />
      <FormField
        control={control}
        name="emi"
        label="EMI from then on"
        optional
        description={`Only if the bank's isn't ${formatCurrency(loan.emi)}`}
        render={(field) => <MoneyInput {...field} placeholder="15587" />}
      />
    </LoanDialog>
  );
}
