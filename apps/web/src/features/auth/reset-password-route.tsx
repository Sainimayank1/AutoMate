import { ErrorCode, RESET_LINK_MINUTES } from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, Link2Off } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  type ResetPasswordFormInput,
  resetPasswordFormSchema,
  type ResetPasswordFormValues,
} from "@/features/auth/auth-form-schemas";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { AuthNotice } from "@/features/auth/components/auth-notice";
import { PasswordInput } from "@/features/auth/components/password-input";
import { PasswordStrength } from "@/features/auth/components/password-strength";
import { SIGN_IN_PANEL } from "@/features/auth/components/sign-in-panel";
import { useResetPassword } from "@/features/auth/hooks/use-auth";
import { normalizeApiError } from "@/lib/api-error";
import { applyServerErrors } from "@/lib/forms";

type Outcome = "form" | "done" | "expired" | "invalid";

/**
 * Stitch screen "Reset Password — Desktop / Mobile". The emailed link carries the token after "#"
 * (never sent to a server); it's read once and dropped from the address bar. Works signed in or
 * out: a reset signs every device out, this one included.
 */
export function Component() {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get("token"));
  const [outcome, setOutcome] = useState<Outcome>(token ? "form" : "invalid");
  const reset = useResetPassword();
  const form = useForm<ResetPasswordFormInput, unknown, ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const { isSubmitting, errors } = form.formState;
  const password = useWatch({ control: form.control, name: "password" });

  useEffect(() => {
    if (location.hash) void navigate(location.pathname, { replace: true });
  }, [location.hash, location.pathname, navigate]);

  const onSubmit = form.handleSubmit(async ({ password: newPassword }) => {
    try {
      await reset.mutateAsync({ token: token ?? "", password: newPassword });
      setOutcome("done");
    } catch (error) {
      const { code } = normalizeApiError(error);
      if (code === ErrorCode.LINK_EXPIRED) setOutcome("expired");
      else if (code === ErrorCode.LINK_INVALID) setOutcome("invalid");
      else applyServerErrors(form.setError, error);
    }
  });

  const deadLinkActions = (
    <>
      <Button asChild>
        <Link to="/forgot-password">Send a new link</Link>
      </Button>
      <Link to="/login" className="ml-auto text-sm font-medium text-primary hover:underline">
        Back to log in
      </Link>
    </>
  );

  return (
    <AuthLayout
      title="Set a new password"
      description="Choose a password you don't use anywhere else."
      {...SIGN_IN_PANEL}
    >
      {outcome === "done" && (
        <AuthNotice
          icon={CircleCheck}
          title="Password updated"
          actions={
            <Button asChild className="w-full">
              <Link to="/login">Log in</Link>
            </Button>
          }
        >
          Every device has been signed out. Log in with your new password.
        </AuthNotice>
      )}
      {outcome === "expired" && (
        <AuthNotice
          icon={Link2Off}
          tone="destructive"
          title="This link has expired"
          actions={deadLinkActions}
        >
          Reset links work for {RESET_LINK_MINUTES} minutes and only once.
        </AuthNotice>
      )}
      {outcome === "invalid" && (
        <AuthNotice
          icon={Link2Off}
          tone="destructive"
          title="This link isn't valid"
          actions={deadLinkActions}
        >
          It may have been used already, or copied only in part. Reset links work for{" "}
          {RESET_LINK_MINUTES} minutes and only once.
        </AuthNotice>
      )}
      {outcome === "form" && (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          <FormError message={errors.root?.server?.message} />
          <FormField
            control={form.control}
            name="password"
            label="New password"
            description={
              <>
                <PasswordStrength password={password} />
                <span className="block pt-1">
                  At least 10 characters. A short phrase is easy to remember.
                </span>
              </>
            }
            render={(field) => <PasswordInput {...field} autoComplete="new-password" />}
          />
          <FormField
            control={form.control}
            name="confirmPassword"
            label="Confirm password"
            render={(field) => <PasswordInput {...field} autoComplete="new-password" />}
          />
          <Button type="submit" size="lg" className="mt-1 h-10 w-full" disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon="inline-start" />}
            Save new password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
