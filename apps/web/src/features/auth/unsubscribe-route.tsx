import { emailUnsubscribeSchema } from "@automate/shared";
import { CircleAlert, CircleCheck, Link2Off, MailX } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { AuthNotice } from "@/features/auth/components/auth-notice";
import { SIGN_IN_PANEL } from "@/features/auth/components/sign-in-panel";
import { useUnsubscribeEmail } from "@/features/notifications/hooks/use-notifications";
import { normalizeApiError } from "@/lib/api-error";

type Outcome = "confirm" | "done" | "invalid" | "error";

/**
 * Stitch screen "Unsubscribe — Desktop / Mobile": the daily reminder email's unsubscribe link. The
 * token comes after "#" (never sent to a server) and is dropped from the address bar; nothing
 * changes until the button is pressed, so a mail scanner opening the link can't unsubscribe anyone.
 * Works signed in or out.
 */
export function Component() {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get("token"));
  const [outcome, setOutcome] = useState<Outcome>(() =>
    emailUnsubscribeSchema.safeParse({ token }).success ? "confirm" : "invalid",
  );
  const unsubscribe = useUnsubscribeEmail();

  useEffect(() => {
    if (location.hash) void navigate(location.pathname, { replace: true });
  }, [location.hash, location.pathname, navigate]);

  const confirm = async () => {
    try {
      await unsubscribe.mutateAsync(token!);
      setOutcome("done");
    } catch (error) {
      const { status } = normalizeApiError(error);
      setOutcome(status === 400 || status === 404 ? "invalid" : "error");
    }
  };

  const settings = (
    <Button asChild>
      <Link to="/settings">Open Settings</Link>
    </Button>
  );

  return (
    <AuthLayout
      title="Daily reminder emails"
      description="The email AutoMate sends when something new needs attention."
      {...SIGN_IN_PANEL}
    >
      {outcome === "confirm" && (
        <AuthNotice
          icon={MailX}
          title="Stop daily reminder emails?"
          actions={
            <>
              <Button disabled={unsubscribe.isPending} onClick={() => void confirm()}>
                {unsubscribe.isPending && <Spinner data-icon="inline-start" />}
                Unsubscribe
              </Button>
              <Link to="/" className="ml-auto text-sm font-medium text-primary hover:underline">
                Open AutoMate
              </Link>
            </>
          }
        >
          You&apos;ll stop getting the daily email of new reminders. Reminders still show in
          AutoMate, and push notifications aren&apos;t affected.
        </AuthNotice>
      )}
      {outcome === "done" && (
        <AuthNotice icon={CircleCheck} title="You're unsubscribed" actions={settings}>
          You won&apos;t get daily reminder emails any more. You can turn them back on in Settings,
          under Reminders &amp; alerts.
        </AuthNotice>
      )}
      {outcome === "invalid" && (
        <AuthNotice
          icon={Link2Off}
          tone="destructive"
          title="This link isn't valid"
          actions={settings}
        >
          It may have been copied only in part. You can turn the daily email off in Settings, under
          Reminders &amp; alerts.
        </AuthNotice>
      )}
      {outcome === "error" && (
        <AuthNotice
          icon={CircleAlert}
          tone="destructive"
          title="Couldn't unsubscribe"
          actions={
            <Button disabled={unsubscribe.isPending} onClick={() => void confirm()}>
              {unsubscribe.isPending && <Spinner data-icon="inline-start" />}
              Try again
            </Button>
          }
        >
          Something went wrong. Check your connection and try again.
        </AuthNotice>
      )}
    </AuthLayout>
  );
}
