import type { AuthSession } from "@automate/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  forgetPendingVerification,
  rememberPendingVerification,
} from "@/features/auth/pending-verification";
import { authService } from "@/features/auth/services/auth-service";
import { dropBrowserPush } from "@/features/notifications/hooks/use-push";
import { useSessionStore } from "@/stores/session-store";

/** Stores the new session. RequireGuest then redirects away from the auth pages. */
function useStartSession() {
  const queryClient = useQueryClient();
  return ({ user, accessToken, persistent }: AuthSession) => {
    queryClient.clear(); // never show a previous user's cached data
    useSessionStore.getState().setSession({ user, accessToken, persistent });
  };
}

// The forms show errors inline (applyServerErrors), so these mutations opt out of the global toast.
const handledByForm = () => {};

export function useLogin() {
  const startSession = useStartSession();
  return useMutation({
    mutationFn: authService.login,
    onSuccess: startSession,
    onError: handledByForm,
  });
}

/** Creates the account and remembers the address for the code screen. */
export function useRegister() {
  return useMutation({
    mutationFn: authService.register,
    onSuccess: ({ email }) => rememberPendingVerification(email),
    onError: handledByForm,
  });
}

export function useVerifyEmail() {
  const startSession = useStartSession();
  return useMutation({
    mutationFn: authService.verifyEmail,
    onSuccess: (session) => {
      forgetPendingVerification();
      startSession(session);
      toast.success(`Welcome to AutoMate, ${session.user.name.split(" ")[0]}.`);
    },
    onError: handledByForm,
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: authService.resendVerification,
    onSuccess: ({ email, sent }) => {
      if (!sent) {
        toast.error("Couldn't send the email right now. Try again in a minute.");
        return;
      }
      rememberPendingVerification(email);
      toast.success(`We've sent a new code to ${email}.`);
    },
  });
}

export function useForgotPassword() {
  return useMutation({ mutationFn: authService.forgotPassword, onError: handledByForm });
}

export function useResetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authService.resetPassword,
    // Every session ended on the server, this tab's included.
    onSuccess: () => {
      useSessionStore.getState().clearSession();
      queryClient.clear();
    },
    onError: handledByForm,
  });
}

export function useLogout({ everywhere = false }: { everywhere?: boolean } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: everywhere ? authService.logoutAll : authService.logout,
    // Only the server's answer deletes the session and clears the httpOnly refresh cookie,
    // so a failed sign-out must not look signed out (the next page load would sign back in).
    onSuccess: async () => {
      await dropBrowserPush();
      useSessionStore.getState().clearSession();
      queryClient.clear();
    },
    onError: () => toast.error("Couldn't sign you out. Check your connection and try again."),
  });
}
