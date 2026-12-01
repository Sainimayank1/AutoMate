import { PASSWORD_MIN_LENGTH } from "@automate/shared";

const LABELS = ["", "Too short", "Fair", "Good", "Strong"] as const;

/**
 * A hint, not a rule: the API only requires the length and refuses breached passwords. Length
 * counts most (passphrases are welcome); a mix of character kinds adds a step.
 */
export function passwordStrength(password: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!password) return { score: 0, label: "" };
  if (password.length < PASSWORD_MIN_LENGTH) return { score: 1, label: LABELS[1] };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password));
  const steps =
    Number(password.length >= 14) + Number(password.length >= 18) + Number(kinds.length >= 3);
  const score = Math.min(4, 2 + steps) as 2 | 3 | 4;
  return { score, label: LABELS[score] };
}
