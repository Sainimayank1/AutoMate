import { emailRequestSchema, type EmailRequestValues, RESET_LINK_MINUTES } from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Mail } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import type { z } from "zod";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { AuthNotice } from "@/features/auth/components/auth-notice";
import { SIGN_IN_PANEL } from "@/features/auth/components/sign-in-panel";
import { useForgotPassword } from "@/features/auth/hooks/use-auth";
import { applyServerErrors } from "@/lib/forms";

/**
 * Stitch screen "Forgot Password — Desktop / Mobile": the form, then the sent state in its place.
 * The answer never says whether the address has an account.
 */
export function Component() {
  const forgot = useForgotPassword();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<z.input<typeof emailRequestSchema>, unknown, EmailRequestValues>({
    resolver: zodResolver(emailRequestSchema),
    defaultValues: { email: "" },
  });
  const { isSubmitting, errors } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await forgot.mutateAsync(values);
      setSentTo(values.email);
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });

  return (
    <AuthLayout
      title="Reset your password"
      description="Enter your account email and we'll send you a link to set a new password."
      {...SIGN_IN_PANEL}
    >
      {sentTo ? (
        <AuthNotice
          icon={Mail}
          title="Check your email"
          actions={
            <Button asChild variant="outline" className="w-full">
              <Link to="/login">Back to log in</Link>
            </Button>
          }
        >
          If an account exists for {sentTo}, a reset link is on its way. It works for{" "}
          {RESET_LINK_MINUTES} minutes.
        </AuthNotice>
      ) : (
        <>
          <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
            <FormError message={errors.root?.server?.message} />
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
            <Button type="submit" size="lg" className="h-10 w-full" disabled={isSubmitting}>
              {isSubmitting && <Spinner data-icon="inline-start" />}
              Send reset link
            </Button>
          </form>
          <Link
            to="/login"
            className="text-center text-sm font-medium text-primary hover:underline"
          >
            Back to log in
          </Link>
        </>
      )}
    </AuthLayout>
  );
}
