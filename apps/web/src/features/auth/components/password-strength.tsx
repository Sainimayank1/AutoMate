import { passwordStrength } from "@/features/auth/password-strength";
import { cn } from "@/lib/utils";

/** Stitch "Reset Password": a 4-segment meter with its label, under the new-password field. */
export function PasswordStrength({ password }: { password: string }) {
  const { score, label } = passwordStrength(password);
  if (!score) return null;
  const tone = score === 1 ? "destructive" : score === 2 ? "warning" : "success";
  return (
    <span className="flex items-center gap-3 pt-1">
      <span className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden>
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={cn(
              "h-1.5 rounded-full",
              segment > score && "bg-muted",
              segment <= score && tone === "destructive" && "bg-destructive",
              segment <= score && tone === "warning" && "bg-warning",
              segment <= score && tone === "success" && "bg-success",
            )}
          />
        ))}
      </span>
      <span
        aria-live="polite"
        className={cn(
          "text-xs",
          tone === "destructive" && "text-destructive",
          tone === "warning" && "text-warning",
          tone === "success" && "text-success",
        )}
      >
        <span className="sr-only">Password strength: </span>
        {label}
      </span>
    </span>
  );
}
