import { Gauge, ShieldCheck, Wrench } from "lucide-react";

import type { AuthHighlight } from "@/features/auth/components/auth-layout";

/** The brand panel of the Stitch "Login" screen, which the verify, forgot and reset screens share. */
export const SIGN_IN_PANEL: {
  eyebrow: string;
  headline: string;
  highlights: AuthHighlight[];
  footer: string;
} = {
  eyebrow: "Intelligent ownership",
  headline: "Know your car, track every rupee, stay ahead of service.",
  highlights: [
    { icon: Gauge, text: "Verified full-tank mileage and cost-per-km tracking" },
    { icon: ShieldCheck, text: "RC, insurance and PUC in one place, with expiry alerts" },
    { icon: Wrench, text: "Service due by date or km, whichever comes first" },
  ],
  footer: "AutoMate India",
};
