import { Smartphone } from "lucide-react";
import { useState } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { offlineEnabled } from "@/lib/env";

const DISMISSED = "automate:install-hint-dismissed";

/** iPhone and iPad, including iPads that present themselves as a Mac. */
const onIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

const installed = () =>
  window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const dismissed = () => {
  try {
    return localStorage.getItem(DISMISSED) === "1";
  } catch {
    return false;
  }
};

/**
 * Safari may delete what a site saved after 7 days without a visit, unless it was added to the
 * home screen (offline-readiness-assessment.md §7): iPhone and iPad users are told once, until
 * they dismiss it. To design: no Stitch screen yet; interim, an alert from design-system.md.
 */
export function InstallHint() {
  const [hidden, setHidden] = useState(
    () => !offlineEnabled() || dismissed() || !onIos() || installed(),
  );
  if (hidden) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      // Not kept: it shows again next time.
    }
    setHidden(true);
  };
  return (
    <Alert role="status">
      <Smartphone />
      <AlertTitle>Add AutoMate to your home screen</AlertTitle>
      <AlertDescription>
        Safari may clear what's saved on this device after 7 days without a visit, including changes
        waiting to sync. From the home screen it's kept: tap Share, then Add to Home Screen.
      </AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="sm" onClick={dismiss}>
          Dismiss
        </Button>
      </AlertAction>
    </Alert>
  );
}
