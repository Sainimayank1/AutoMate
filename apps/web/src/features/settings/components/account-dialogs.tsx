import {
  type ChangeEmailInput,
  changeEmailSchema,
  type ChangeEmailValues,
  changePasswordSchema,
  type ChangePasswordValues,
  type ConfirmEmailChangeInput,
  confirmEmailChangeSchema,
  type ConfirmEmailChangeValues,
  deleteAccountSchema,
  type DeleteAccountValues,
  ErrorCode,
  RESEND_COOLDOWN_SECONDS,
  updateProfileSchema,
  type UserProfile,
  VERIFICATION_CODE_MINUTES,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { type ReactNode, useState } from "react";
import { type Control, type FieldValues, type Resolver, useForm } from "react-hook-form";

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
import { PasswordInput } from "@/features/auth/components/password-input";
import { formatCountdown, useSecondsUntil } from "@/features/auth/hooks/use-seconds-until";
import {
  useChangePassword,
  useConfirmEmailChange,
  useDeleteAccount,
  useRequestEmailChange,
  useUpdateProfile,
} from "@/features/settings/hooks/use-settings";
import { normalizeApiError } from "@/lib/api-error";
import { applyServerErrors } from "@/lib/forms";

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

/** One dialog frame for the forms: title, description, the fields, Cancel (or Back) and the action. */
function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  step,
  formId,
  submitting,
  submitLabel,
  destructive,
  back,
  children,
}: DialogProps & {
  title: string;
  description: string;
  /** "Step 1 of 2", beside the title. */
  step?: string;
  formId: string;
  submitting: boolean;
  submitLabel: string;
  destructive?: boolean;
  /** Replaces Cancel with Back. */
  back?: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-baseline justify-between gap-3 pr-6">
            <DialogTitle>{title}</DialogTitle>
            {step && <span className="text-xs text-muted-foreground tabular-nums">{step}</span>}
          </div>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => (back ? back() : onOpenChange(false))}
          >
            {back ? "Back" : "Cancel"}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={submitting}
            variant={destructive ? "destructive" : "default"}
          >
            {submitting && <Spinner data-icon="inline-start" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useSchemaForm<T extends FieldValues>(
  schema: Parameters<typeof zodResolver>[0],
  defaults: T,
) {
  const form = useForm<T>({
    resolver: zodResolver(schema) as unknown as Resolver<T>,
    defaultValues: defaults as never,
  });
  return { form, control: form.control as unknown as Control<T> };
}

export function EditProfileDialog({ user, ...props }: DialogProps & { user: UserProfile }) {
  const update = useUpdateProfile();
  const { form, control } = useSchemaForm<{ name: string }>(updateProfileSchema, {
    name: user.name,
  });
  const submit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      props.onOpenChange(false);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  return (
    <FormDialog
      {...props}
      title="Edit profile"
      description="Your name as AutoMate shows it."
      formId="profile-form"
      submitting={form.formState.isSubmitting}
      submitLabel="Save"
    >
      <form
        id="profile-form"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
      >
        <FormError message={form.formState.errors.root?.server?.message} />
        <FormField
          control={control}
          name="name"
          label="Name"
          render={(field) => <Input {...field} className="h-10" />}
        />
      </form>
    </FormDialog>
  );
}

// Called from event handlers only; the purity rule can't see that through handleSubmit.
const now = () => Date.now();

const CODE_ERRORS: (string | null)[] = [
  ErrorCode.CODE_INVALID,
  ErrorCode.CODE_EXPIRED,
  ErrorCode.CODE_ATTEMPTS_EXCEEDED,
];

/**
 * Stitch "Change Email Dialog": the new address and the current password, then the code sent to
 * the new inbox. The sign-in email changes only when the code is confirmed.
 */
export function ChangeEmailDialog(props: DialogProps) {
  const [sent, setSent] = useState<{ email: string; at: number } | null>(null);
  const request = useRequestEmailChange();
  const confirm = useConfirmEmailChange();
  const details = useSchemaForm<ChangeEmailInput>(changeEmailSchema, {
    email: "",
    currentPassword: "",
  });
  const code = useSchemaForm<ConfirmEmailChangeInput>(confirmEmailChangeSchema, { otp: "" });
  // Capped: right after sending, the clock is up to a second behind until its next tick.
  const secondsLeft = Math.min(
    useSecondsUntil((sent?.at ?? 0) + RESEND_COOLDOWN_SECONDS * 1000),
    RESEND_COOLDOWN_SECONDS,
  );

  const sendCode = details.form.handleSubmit(async (values) => {
    try {
      const result = await request.mutateAsync(values as ChangeEmailValues);
      if (!result.sent) {
        details.form.setError("root.server", {
          message: "Couldn't send the email right now. Try again in a minute.",
        });
        return;
      }
      setSent({ email: result.email, at: now() });
      code.form.reset({ otp: "" });
    } catch (error) {
      applyServerErrors(details.form.setError, error);
    }
  });

  const confirmCode = code.form.handleSubmit(async (values) => {
    try {
      await confirm.mutateAsync(values as ConfirmEmailChangeValues);
      props.onOpenChange(false);
    } catch (error) {
      const apiError = normalizeApiError(error);
      if (CODE_ERRORS.includes(apiError.code)) {
        code.form.setError("otp", { type: "server", message: apiError.message });
      } else {
        applyServerErrors(code.form.setError, error);
      }
    }
  });

  if (!sent) {
    return (
      <FormDialog
        {...props}
        title="Change email"
        step="Step 1 of 2"
        description="We'll send a code to the new address. Your email stays the same until you confirm it."
        formId="change-email-form"
        submitting={details.form.formState.isSubmitting}
        submitLabel="Send code"
      >
        <form
          id="change-email-form"
          noValidate
          onSubmit={(event) => void sendCode(event)}
          className="flex flex-col gap-4"
        >
          <FormError message={details.form.formState.errors.root?.server?.message} />
          <FormField
            control={details.control}
            name="email"
            label="New email"
            render={(field) => (
              <Input {...field} type="email" autoComplete="email" className="h-10" />
            )}
          />
          <FormField
            control={details.control}
            name="currentPassword"
            label="Current password"
            render={(field) => <PasswordInput {...field} autoComplete="current-password" />}
          />
        </form>
      </FormDialog>
    );
  }

  return (
    <FormDialog
      {...props}
      title="Check your new email"
      step="Step 2 of 2"
      description={`We sent a 6-digit code to ${sent.email}. It expires in ${VERIFICATION_CODE_MINUTES} minutes.`}
      formId="confirm-email-form"
      submitting={code.form.formState.isSubmitting}
      submitLabel="Confirm email"
      back={() => setSent(null)}
    >
      <form
        id="confirm-email-form"
        noValidate
        onSubmit={(event) => void confirmCode(event)}
        className="flex flex-col gap-4"
      >
        <FormError message={code.form.formState.errors.root?.server?.message} />
        <FormField
          control={code.control}
          name="otp"
          label="Verification code"
          render={(field) => (
            <Input
              {...field}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              autoFocus
              placeholder="000000"
              className="h-12 text-center font-mono text-2xl tracking-widest tabular-nums"
            />
          )}
        />
        <Button
          type="button"
          variant="link"
          className="h-auto self-start px-0 tabular-nums"
          disabled={secondsLeft > 0 || request.isPending}
          onClick={() => void sendCode()}
        >
          {request.isPending && <Spinner data-icon="inline-start" />}
          {secondsLeft > 0 ? `Resend code in ${formatCountdown(secondsLeft)}` : "Resend code"}
        </Button>
      </form>
    </FormDialog>
  );
}

export function ChangePasswordDialog(props: DialogProps) {
  const change = useChangePassword();
  const { form, control } = useSchemaForm<ChangePasswordValues>(changePasswordSchema, {
    currentPassword: "",
    newPassword: "",
  });
  const submit = form.handleSubmit(async (values) => {
    try {
      await change.mutateAsync(values);
      props.onOpenChange(false);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  return (
    <FormDialog
      {...props}
      title="Change password"
      description="Your other devices are signed out; this one stays signed in."
      formId="password-form"
      submitting={form.formState.isSubmitting}
      submitLabel="Change password"
    >
      <form
        id="password-form"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
      >
        <FormError message={form.formState.errors.root?.server?.message} />
        <FormField
          control={control}
          name="currentPassword"
          label="Current password"
          render={(field) => <PasswordInput {...field} autoComplete="current-password" />}
        />
        <FormField
          control={control}
          name="newPassword"
          label="New password"
          description="At least 10 characters. A short phrase is easy to remember."
          render={(field) => <PasswordInput {...field} autoComplete="new-password" />}
        />
      </form>
    </FormDialog>
  );
}

export function DeleteAccountDialog(props: DialogProps) {
  const remove = useDeleteAccount();
  const { form, control } = useSchemaForm<{ password: string; confirm: string }>(
    deleteAccountSchema,
    {
      password: "",
      confirm: "",
    },
  );
  const submit = form.handleSubmit(async (values) => {
    try {
      await remove.mutateAsync(values as DeleteAccountValues);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });
  return (
    <FormDialog
      {...props}
      title="Delete your account?"
      description="Your vehicles, records, documents and their files are deleted for good, also for the people you share a vehicle with; to keep one going, transfer it first. This can't be undone. Back up first if you might want them."
      formId="delete-account-form"
      submitting={form.formState.isSubmitting}
      submitLabel="Delete account"
      destructive
    >
      <form
        id="delete-account-form"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
      >
        <FormError message={form.formState.errors.root?.server?.message} />
        <FormField
          control={control}
          name="password"
          label="Password"
          render={(field) => <PasswordInput {...field} autoComplete="current-password" />}
        />
        <FormField
          control={control}
          name="confirm"
          label="Type DELETE to confirm"
          render={(field) => <Input {...field} autoComplete="off" className="h-10" />}
        />
      </form>
    </FormDialog>
  );
}
