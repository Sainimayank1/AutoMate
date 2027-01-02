import { z } from "zod/mini";

const envSchema = z.object({
  /** An absolute URL, or a path on this site (`/api/v1`) when a proxy serves both, as in Docker. */
  VITE_API_BASE_URL: z.union([
    z.url(),
    z.string().check(z.regex(/^\/(?!\/)/, "must be a URL or a path such as /api/v1")),
  ]),
  /** Map tiles ({z}/{x}/{y}); OpenStreetMap's own when unset (light use, attribution shown). */
  VITE_MAP_TILE_URL: z.optional(z.string()),
  /**
   * "true" keeps the app and signed-in data on the device for offline use (docs/architecture/offline.md).
   * Blank is off: the self-hosted image's build passes it empty when it isn't set.
   */
  VITE_OFFLINE: z.optional(z.enum(["true", "false", ""])),
  /** Who runs this server and how to reach them, on the Terms and Privacy pages. Blank is unset. */
  VITE_OPERATOR_NAME: z.optional(z.string()),
  VITE_CONTACT_EMAIL: z.optional(z.union([z.email(), z.literal("")])),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, unknown>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${z.prettifyError(result.error)}\n` +
        "Copy apps/web/.env.example to apps/web/.env and fill in the values.",
    );
  }
  return result.data;
}

/** Validated at import time, so a missing variable fails on startup, not on first API call. */
export const env = parseEnv(import.meta.env);

/** Read on each call, so tests can turn it on. */
export const offlineEnabled = () => env.VITE_OFFLINE === "true";
