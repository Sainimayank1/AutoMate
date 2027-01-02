import { zodResolver } from "@hookform/resolvers/zod";
import { BellRing, ChartNoAxesCombined, Warehouse } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  type RegisterFormInput,
  registerFormSchema,
  type RegisterFormValues,
} from "@/features/auth/auth-form-schemas";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { PasswordInput } from "@/features/auth/components/password-input";
import { PasswordStrength } from "@/features/auth/components/password-strength";
import { useRegister } from "@/features/auth/hooks/use-auth";
import { applyServerErrors } from "@/lib/forms";

/**
 * Stitch screen "Register — Desktop / Mobile" (strength meter and "Confirm password"), without
 * Google sign-up and the OTP phone field. Registering doesn't sign in: the next step is the
 * emailed code.
 */
export function Component() {
  const register = useRegister();
  const navigate = useNavigate();
  const form = useForm<RegisterFormInput, unknown, RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "", acceptedTerms: false },
  });
  const { isSubmitting, errors } = form.formState;
  const password = useWatch({ control: form.control, name: "password" });

  const onSubmit = form.handleSubmit(async ({ confirmPassword: _confirm, ...values }) => {
    try {
      const { sent } = await register.mutateAsync(values);
      if (!sent) {
        toast.error(
          "Your account is ready, but we couldn't send the code just now. Choose Resend code in a minute.",
        );
      }
      void navigate("/verify-email");
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });

  return (
    <AuthLayout
      title="Create your account"
      description="Set up your AutoMate profile and add your first vehicle in minutes."
      eyebrow="Built for Indian car owners"
      headline="Your entire vehicle lifecycle in one precision cockpit."
      highlights={[
        { icon: Warehouse, text: "A multi-vehicle garage with RTO and spec profiles" },
        {
          icon: ChartNoAxesCombined,
          text: "True cost of ownership, with EMI kept apart from running costs",
        },
        { icon: BellRing, text: "Service, PUC and insurance reminders before they're due" },
      ]}
      footer="Defaults to ₹ (INR), km and km/L; change them in Settings"
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={errors.root?.server?.message} />
        <FormField
          control={form.control}
          name="name"
          label="Full name"
          render={(field) => (
            <Input {...field} autoComplete="name" placeholder="Arjun Mehta" className="h-10" />
          )}
        />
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
          description={
            <>
              <PasswordStrength password={password} />
              <span className="block pt-1">
                Use at least 10 characters. A short phrase is easy to remember.
              </span>
            </>
          }
          render={(field) => (
            <PasswordInput
              {...field}
              autoComplete="new-password"
              placeholder="Minimum 10 characters"
            />
          )}
        />
        <FormField
          control={form.control}
          name="confirmPassword"
          label="Confirm password"
          render={(field) => <PasswordInput {...field} autoComplete="new-password" />}
        />
        <Controller
          control={form.control}
          name="acceptedTerms"
          render={({ field, fieldState }) => (
            <Field orientation="horizontal" data-invalid={fieldState.invalid}>
              <Checkbox
                id="accept-terms"
                checked={field.value}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}
              />
              <FieldContent>
                <FieldLabel htmlFor="accept-terms" className="font-normal text-muted-foreground">
                  {/* New tabs keep what's typed; the span keeps the label's text flowing. */}
                  <span>
                    I agree to the{" "}
                    <Link
                      to="/terms"
                      target="_blank"
                      className="font-medium text-primary underline underline-offset-4"
                    >
                      Terms of Service
                    </Link>{" "}
                    and{" "}
                    <Link
                      to="/privacy"
                      target="_blank"
                      className="font-medium text-primary underline underline-offset-4"
                    >
                      Privacy Policy
                    </Link>
                  </span>
                </FieldLabel>
                <FieldError errors={[fieldState.error]} />
              </FieldContent>
            </Field>
          )}
        />
        <Button type="submit" size="lg" className="mt-1 h-10 w-full" disabled={isSubmitting}>
          {isSubmitting && <Spinner data-icon="inline-start" />}
          Create AutoMate account
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
