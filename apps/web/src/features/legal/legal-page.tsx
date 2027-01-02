import type { ReactNode } from "react";
import { Link, ScrollRestoration } from "react-router";

import { BrandLogo } from "@/components/layout/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { env } from "@/lib/env";
import { formatDate } from "@/utils/format";

/** When the wording of either page last changed: update it with the text. */
const UPDATED = "2027-01-02";

export const linkClass = "font-medium text-primary underline underline-offset-4";

/** Who runs this server: anyone can host AutoMate, so the name comes from the build's settings. */
export function OperatorName() {
  return env.VITE_OPERATOR_NAME || "the operator of this AutoMate server";
}

/** How to reach the operator, for the end of both pages. */
export function ContactDetails() {
  const email = env.VITE_CONTACT_EMAIL;
  return email ? (
    <p>
      Write to <OperatorName /> at{" "}
      <a href={`mailto:${email}`} className={linkClass}>
        {email}
      </a>
      .
    </p>
  ) : (
    <p>Contact the person or organisation that gave you access to this AutoMate server.</p>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="font-heading text-lg font-medium text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Stitch "Privacy Policy" / "Terms of Service — Desktop / Mobile": a public reading page outside the
 * app shell. The wording is ours, not Stitch's: it has to match what the app does.
 */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <title>{`${title} · AutoMate`}</title>
      <ScrollRestoration />
      <header className="sticky top-0 z-20 h-14 border-b bg-background md:h-16">
        <div className="mx-auto flex h-full max-w-280 items-center justify-between gap-4 px-6">
          <Link to="/" aria-label="Open AutoMate">
            <BrandLogo />
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-172.5 flex-1 flex-col gap-8 px-6 py-8 md:gap-10 md:py-12">
        <main className="flex flex-1 flex-col gap-8 text-sm leading-relaxed text-muted-foreground md:gap-9">
          <div className="flex flex-col gap-2.5">
            <h1 className="font-heading text-3xl font-medium text-foreground md:text-4xl">
              {title}
            </h1>
            <p className="text-xs tabular-nums">Last updated {formatDate(UPDATED)}</p>
          </div>
          {children}
        </main>
        <footer className="flex flex-wrap gap-x-6 border-t pt-4 text-xs text-muted-foreground">
          <Link to="/terms" className="py-3 underline underline-offset-2 hover:text-foreground">
            Terms of Service
          </Link>
          <Link to="/privacy" className="py-3 underline underline-offset-2 hover:text-foreground">
            Privacy Policy
          </Link>
        </footer>
      </div>
    </div>
  );
}
