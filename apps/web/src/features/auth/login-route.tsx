import { ErrorCode, type LoginInput, loginSchema, type LoginValues } from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { PasswordInput } from "@/features/auth/components/password-input";
import { SIGN_IN_PANEL } from "@/features/auth/components/sign-in-panel";
import { useLogin } from "@/features/auth/hooks/use-auth";
import { rememberPendingVerification } from "@/features/auth/pending-verification";
import { normalizeApiError } from "@/lib/api-error";
import { applyServerErrors } from "@/lib/forms";

/**
 * Stitch screen "Login — Desktop / Mobile", with "Forgot password?" beside "Keep me signed in".
 * Google and OTP sign-in are intentionally not offered.
 */
export function Component() {
  const login = useLogin();
  const navigate = useNavigate();
  const form = useForm<LoginInput, unknown, LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", rememberMe: true },
  });
  const { isSubmitting, errors } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await login.mutateAsync(values); // success: RequireGuest redirects to the requested page
    } catch (error) {
      // The right password for an unverified address: a code is on its way, so go and enter it.
      const apiError = normalizeApiError(error);
      if (apiError.code === ErrorCode.EMAIL_NOT_VERIFIED) {
        rememberPendingVerification(values.email);
        toast(apiError.message); // whether a code went out
        void navigate("/verify-email");
        return;
      }
      applyServerErrors(form.setError, error);
    }
  });

  return (
    <AuthLayout
      title="Log in"
      description="Sign in to access your garage and vehicle records."
      {...SIGN_IN_PANEL}
    >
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
        <FormField
          control={form.control}
          name="password"
          label="Password"
          render={(field) => (
            <PasswordInput
              {...field}
              autoComplete="current-password"
              placeholder="Enter your password"
            />
          )}
        />
        <Controller
          control={form.control}
          name="rememberMe"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-3">
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="remember-me"
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                  onBlur={field.onBlur}
                />
                <FieldLabel htmlFor="remember-me" className="font-normal text-muted-foreground">
                  Keep me signed in on this device
                </FieldLabel>
              </Field>
              <Link
                to="/forgot-password"
                className="shrink-0 text-sm font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          )}
        />
        <Button type="submit" size="lg" className="mt-2 h-10 w-full" disabled={isSubmitting}>
          {isSubmitting && <Spinner data-icon="inline-start" />}
          Sign in to AutoMate
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        New to AutoMate?{" "}
        <Link to="/register" className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
