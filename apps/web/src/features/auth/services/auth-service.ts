import type {
  AuthSession,
  EmailRequestValues,
  LoginValues,
  RegisterValues,
  ResetPasswordValues,
  VerificationSent,
  VerifyEmailValues,
} from "@automate/shared";

import { request } from "@/lib/api-client";

/** Auth endpoints. The refresh cookie is set and cleared by the API; JavaScript never sees it. */
export const authService = {
  login: (values: LoginValues) =>
    request<AuthSession>({ method: "POST", url: "/auth/login", data: values }),
  /** Doesn't sign in: a code is emailed first. */
  register: (values: RegisterValues) =>
    request<VerificationSent>({ method: "POST", url: "/auth/register", data: values }),
  verifyEmail: (values: VerifyEmailValues) =>
    request<AuthSession>({ method: "POST", url: "/auth/verify-email", data: values }),
  resendVerification: (values: EmailRequestValues) =>
    request<VerificationSent>({ method: "POST", url: "/auth/resend-verification", data: values }),
  forgotPassword: (values: EmailRequestValues) =>
    request<void>({ method: "POST", url: "/auth/forgot-password", data: values }),
  resetPassword: (values: ResetPasswordValues) =>
    request<void>({ method: "POST", url: "/auth/reset-password", data: values }),
  logout: () => request<void>({ method: "POST", url: "/auth/logout" }),
  /** Every session ends, this one included. */
  logoutAll: () => request<void>({ method: "POST", url: "/auth/logout-all" }),
};
