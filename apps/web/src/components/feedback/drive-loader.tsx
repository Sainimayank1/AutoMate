import type { ReactNode } from "react";

/** Two copies side by side: sliding one scene width (720) left lands on an identical frame. */
function Loop({ className, children }: { className: string; children: ReactNode }) {
  return (
    <g className={className}>
      <g>{children}</g>
      <g transform="translate(720 0)">{children}</g>
    </g>
  );
}

/** Rests on the road at y=184; turns about once per circumference of road that passes. */
function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 159)`}>
      <g className="origin-center [transform-box:fill-box] motion-safe:animate-[spin_350ms_linear_infinite]">
        <circle r="25" className="fill-background stroke-foreground" strokeWidth="2" />
        <circle r="17" className="fill-secondary stroke-muted-foreground" strokeWidth="1.25" />
        {[0, 72, 144, 216, 288].map((angle) => (
          <path
            key={angle}
            d="M-1.5 -4L-3 -15.5M1.5 -4L3 -15.5"
            transform={`rotate(${angle})`}
            className="stroke-foreground"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        ))}
        <circle r="4" className="fill-secondary stroke-foreground" strokeWidth="1.25" />
      </g>
    </g>
  );
}

/**
 * Stitch "App Loader — Desktop / Mobile": a car driving through the city at night. The car stays
 * centred and the world streams past it. Deviations: theme tokens, a smoother body, a mask for the
 * edge fade, and no wordmark or visible label. Still with reduced motion.
 */
export function DriveLoader() {
  return (
    <div
      aria-hidden
      className="flex w-full max-w-180 justify-center overflow-hidden mask-x-from-80%"
    >
      <svg viewBox="0 0 720 220" fill="none" className="w-130 shrink-0 sm:w-full">
        <Loop className="fill-foreground/5 motion-safe:animate-[drive_24s_linear_infinite]">
          <path d="M0 184V150Q90 132 180 148T360 142T580 146Q650 158 720 150V184Z" />
          <path d="M44 184V122H70V184ZM74 184V108H92V184ZM108 184V130H140V184ZM260 184V116H282V184ZM286 184V128H314V184ZM430 184V112H450V184ZM454 184V124H488V184ZM610 184V118H634V184ZM638 184V132H666V184Z" />
        </Loop>

        <Loop className="motion-safe:animate-[drive_5s_linear_infinite]">
          {[90, 330, 570].map((x) => (
            <g key={x} strokeWidth="2" strokeLinecap="round">
              <path d={`M${x} 184V56H${x + 20}`} className="stroke-foreground/15" />
              <path d={`M${x + 13} 59H${x + 20}`} className="stroke-foreground/60" />
            </g>
          ))}
          {[210, 450, 670].map((x) => (
            <g key={x}>
              <path d={`M${x} 184V146`} className="stroke-foreground/15" strokeWidth="2" />
              <ellipse cx={x} cy="134" rx="15" ry="20" className="fill-foreground/10" />
            </g>
          ))}
        </Loop>

        <path d="M0 184H720" className="stroke-foreground/25" strokeWidth="1.5" />
        <Loop className="motion-safe:animate-[drive_1600ms_linear_infinite]">
          <path
            d="M12 200H720"
            strokeDasharray="44 46"
            className="stroke-foreground/60"
            strokeWidth="2.5"
          />
        </Loop>

        <g className="stroke-foreground" strokeWidth="1.5" strokeLinecap="round">
          <path
            d="M112 98H168"
            className="opacity-30 motion-safe:animate-[streak_900ms_linear_infinite]"
          />
          <path
            d="M84 124H164"
            className="opacity-30 motion-safe:animate-[streak_900ms_linear_-300ms_infinite]"
          />
          <path
            d="M120 150H170"
            className="opacity-30 motion-safe:animate-[streak_900ms_linear_-600ms_infinite]"
          />
        </g>

        <g className="motion-safe:animate-[suspension_700ms_ease-in-out_infinite_alternate]">
          <path d="M530 128L720 104V184H640L534 142Z" className="fill-foreground/8" />
          <g strokeLinecap="round" strokeLinejoin="round">
            <path d="M244 62H336" className="stroke-muted-foreground" strokeWidth="2" />
            <path
              d="M215 164H196Q184 164 184 152V128Q184 116 191 107L208 84Q218 69 236 68L338 67Q366 67 388 82L424 106L490 113Q525 117 533 134L538 151Q540 164 526 164H505A35 35 0 0 0 435 164H285A35 35 0 0 0 215 164Z"
              className="fill-secondary stroke-foreground"
              strokeWidth="2"
            />
            <path
              d="M212 104L224 85Q229 78 238 78L306 77V104ZM318 77H338Q360 77 378 89L401 105L318 104Z"
              className="fill-background stroke-foreground"
              strokeWidth="1.5"
            />
            <path
              d="M312 106V158M424 106L410 118L408 134M200 116L500 121M292 155H428"
              className="stroke-foreground/25"
              strokeWidth="1.25"
            />
            <path d="M284 125H300M380 125H396" className="stroke-foreground" strokeWidth="2" />
          </g>
          <path d="M502 119L522 123Q529 127 531 135L511 131Z" className="fill-brand" />
          <path d="M185 118H196L193 131H185Z" className="fill-destructive" />
        </g>

        <Wheel x={250} />
        <Wheel x={470} />
      </svg>
    </div>
  );
}
