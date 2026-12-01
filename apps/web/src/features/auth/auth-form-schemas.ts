import { newPasswordSchema, registerSchema } from "@automate/shared";
import { z } from "zod";

/** Typing the password twice is a form concern: the API takes it once. */
const confirmed = <T extends { password: string; confirmPassword: string }>(value: T) =>
  value.password === value.confirmPassword;
const MISMATCH = { path: ["confirmPassword"], message: "The passwords don't match" };

export const registerFormSchema = registerSchema
  .extend({ confirmPassword: z.string().min(1, "Type the password again") })
  .refine(confirmed, MISMATCH);
export type RegisterFormInput = z.input<typeof registerFormSchema>;
export type RegisterFormValues = z.output<typeof registerFormSchema>;

export const resetPasswordFormSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Type the password again"),
  })
  .refine(confirmed, MISMATCH);
export type ResetPasswordFormInput = z.input<typeof resetPasswordFormSchema>;
export type ResetPasswordFormValues = z.output<typeof resetPasswordFormSchema>;
