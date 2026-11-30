import type { VehiclePhoto } from "@automate/shared";
import { cn } from "cn";
import { Car } from "lucide-react";
import { type ReactNode, useState } from "react";

type VehicleImageProps = {
  make: string;
  model: string;
  /** The vehicle's photo; without one (or when its link fails), the outline of a car. */
  photo?: VehiclePhoto | null;
  /** `thumb`: 40px tile for switchers and lists; `panel`: fills its container (cards, heroes). */
  variant?: "thumb" | "panel";
  className?: string;
  /** Show the make and model under the icon. Turn off when the caller overlays the name itself. */
  showLabel?: boolean;
  /** Overlays (status badge, plate) positioned by the caller. */
  children?: ReactNode;
};

/**
 * Vehicle visual: the user's own photo, `object-cover` in the caller's frame (the 400px preview
 * where that's enough), or the design-system fallback: a graphite panel, a thin car outline and
 * the make and model.
 */
export function VehicleImage({
  make,
  model,
  photo,
  variant = "panel",
  className,
  showLabel = true,
  children,
}: VehicleImageProps) {
  // A link that failed (expired, or storage unreachable) falls back to the outline.
  const [broken, setBroken] = useState<string | null>(null);
  const src = photo && (variant === "thumb" ? photo.thumbnailUrl : photo.url);
  const shown = src && src !== broken ? src : null;

  if (variant === "thumb") {
    return (
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-elevated",
          className,
        )}
        aria-hidden
      >
        {shown ? (
          <img
            src={shown}
            alt=""
            className="size-full object-cover"
            onError={() => setBroken(shown)}
          />
        ) : (
          <Car className="size-5 text-muted-foreground" strokeWidth={1.5} />
        )}
      </span>
    );
  }

  return (
    <div className={cn("relative isolate overflow-hidden bg-elevated", className)}>
      {shown && photo ? (
        <img
          src={shown}
          // The preview is enough for a small frame on a 1x screen.
          srcSet={`${photo.thumbnailUrl} 400w, ${photo.url} 2048w`}
          sizes="(min-width: 1024px) 40vw, 100vw"
          alt={`${make} ${model}`.trim()}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 -z-10 size-full object-cover"
          onError={() => setBroken(shown)}
        />
      ) : (
        <div
          className="absolute inset-0 -z-10 flex flex-col items-center justify-center gap-2 text-muted-foreground"
          aria-hidden
        >
          <Car className="size-16 opacity-60" strokeWidth={1} />
          {showLabel && (
            <span className="text-xs">
              {make} {model}
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
