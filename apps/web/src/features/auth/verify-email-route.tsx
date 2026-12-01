import {
  ErrorCode,
  RESEND_COOLDOWN_SECONDS,
  VERIFICATION_CODE_MINUTES,
  type VerifyEmailInput,
  verifyEmailSchema,
  type VerifyEmailValues,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { SIGN_IN_PANEL } from "@/features/auth/components/sign-in-panel";
import { useResendVerification, useVerifyEmail } from "@/features/auth/hooks/use-auth";
import { formatCountdown, useSecondsUntil } from "@/features/auth/hooks/use-seconds-until";
import {
  forgetPendingVerification,
  pendingVerification,
  resendAvailableAt,
} from "@/features/auth/pending-verification";
import { normalizeApiError } from "@/lib/api-error";
import { applyServerErrors } from "@/lib/forms";

const CODE_ERRORS: (string | null)[] = [
  ErrorCode.CODE_INVALID,
  ErrorCode.CODE_EXPIRED,
  ErrorCode.CODE_ATTEMPTS_EXCEEDED,
];

/**
 * Stitch screen "Verify Email — Desktop / Mobile". The address comes from this tab's session
 * storage, so a refresh keeps the flow; without it (another tab, a later visit) the screen asks
 * for it. Deviation: the closing note points to the spam folder instead of "Didn't create an
 * account?", which suits the email rather than this screen.
 */
export function Component() {
  const [pending] = useState(pendingVerification);
  const [sentAt, setSentAt] = useState(pending?.sentAt ?? 0);
  const verify = useVerifyEmail();
  const resend = useResendVerification();
  const form = useForm<VerifyEmailInput, unknown, VerifyEmailValues>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: { email: pending?.email ?? "", otp: "" },
  });
  const { isSubmitting, errors } = form.formState;
  // Capped: right after a resend the clock is up to a second behind until its next tick.
  const secondsLeft = Math.min(useSecondsUntil(resendAvailableAt(sentAt)), RESEND_COOLDOWN_SECONDS);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await verify.mutateAsync(values); // success: signed in, RequireGuest redirects to the dashboard
    } catch (error) {
      const apiError = normalizeApiError(error);
      if (CODE_ERRORS.includes(apiError.code)) {
        form.setError("otp", { type: "server", message: apiError.message });
      } else {
        applyServerErrors(form.setError, error);
      }
    }
  });

  const onResend = async () => {
    if (!(await form.trigger("email"))) return;
    try {
      const { sent } = await resend.mutateAsync({ email: form.getValues("email") });
      if (sent) {
        setSentAt(Date.now());
        form.resetField("otp");
      }
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  };

  return (
    <AuthLayout
      title="Check your email"
      description={
        pending
          ? `We sent a 6-digit code to ${pending.email}. It expires in ${VERIFICATION_CODE_MINUTES} minutes.`
          : "Enter the email you signed up with and the 6-digit code we sent to it."
      }
      {...SIGN_IN_PANEL}
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={errors.root?.server?.message} />
        {!pending && (
          <FormField
            control={form.control}
            name="email"
            label="Email address"
            render={(field) => (
              <Input
                {...field}
                type="email"
                autoComplete="email"
                placeholder="arjun.mehta@example.in"
                className="h-10"
              />
            )}
          />
        )}
        <FormField
          control={form.control}
          name="otp"
          label="Verification code"
          render={(field) => (
            <Input
              {...field}
              // A pasted "482 913" is fine: the schema drops the space.
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              autoFocus
              placeholder="000000"
              className="h-12 text-center font-mono text-2xl tracking-widest tabular-nums"
            />
          )}
        />
        <Button type="submit" size="lg" className="mt-1 h-10 w-full" disabled={isSubmitting}>
          {isSubmitting && <Spinner data-icon="inline-start" />}
          Verify email
        </Button>
      </form>

      <div className="flex items-center justify-between gap-4">
        <Button
          type="button"
          variant="link"
          className="h-auto px-0 tabular-nums"
          disabled={secondsLeft > 0 || resend.isPending}
          onClick={() => void onResend()}
        >
          {resend.isPending && <Spinner data-icon="inline-start" />}
          {secondsLeft > 0 ? `Resend code in ${formatCountdown(secondsLeft)}` : "Resend code"}
        </Button>
        <Link
          to="/register"
          onClick={forgetPendingVerification}
          className="text-sm font-medium text-primary hover:underline"
        >
          Use a different email
        </Link>
      </div>

      <p className="border-t pt-4 text-xs text-muted-foreground">
        Can't find it? Check your spam folder, or resend the code.
      </p>
    </AuthLayout>
  );
}
