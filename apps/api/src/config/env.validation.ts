import { z } from "zod";

const flag = z.enum(["true", "false"]).transform((value) => value === "true");

/** Comma-separated origins, e.g. "https://automate.app,https://www.automate.app". */
const origins = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.union([z.literal("*"), z.url({ protocol: /^https?$/ })])).min(1));

/** Required for a bucket (r2 / s3); the local provider needs none of them. */
const STORAGE_KEYS = [
  "STORAGE_BUCKET",
  "STORAGE_REGION",
  "STORAGE_ACCESS_KEY",
  "STORAGE_SECRET_KEY",
  "STORAGE_ENDPOINT",
] as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    API_PREFIX: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .default("api"),
    API_VERSION: z
      .string()
      .regex(/^v\d+$/, "must look like v1")
      .default("v1"),

    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

    FRONTEND_URL: origins.default(["http://localhost:5173"]),
    /** Reverse-proxy hops in front of the API (Render: 1), so rate limits see the real client IP. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    /** Shared with the optional Cloudflare Pages API proxy, which sends the client's address. */
    PROXY_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
    SWAGGER_ENABLED: flag.optional(),
    /**
     * Oldest web build the API serves, as an ISO time (the web sends its build time). Set it when
     * a deploy changes what a write means, to the time of that deploy; unset, every build is served.
     */
    MIN_WEB_CLIENT: z.iso
      .datetime({ message: "must be an ISO time, e.g. 2026-12-10T00:00:00Z" })
      .optional(),

    // The global auth guard verifies access tokens on every non-public route, so this is always required.
    JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),
    /**
     * SameSite for the refresh-token cookie. Keep "lax" when web and API share a site
     * (localhost, or app.example.in + api.example.in); "none" (always Secure) only if they don't.
     */
    REFRESH_COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),

    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),

    REDIS_ENABLED: flag.default(false),
    REDIS_HOST: z.string().default("localhost"),
    REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),

    /**
     * Reverse geocoding for the fuel form's automatic location. Any Nominatim-compatible
     * `/reverse` endpoint: the public OpenStreetMap one (default; fine for development, max
     * 1 request/s) or a keyed provider such as LocationIQ in production (key sent as `key`).
     */
    GEOCODER_URL: z
      .url({ protocol: /^https?$/ })
      .default("https://nominatim.openstreetmap.org/reverse"),
    GEOCODER_API_KEY: z.string().optional(),
    /**
     * Driving routes for trips: any OSRM-compatible server. The public demo (default) is for
     * development only (light use); point production at a hosted or self-run OSRM.
     */
    ROUTER_URL: z.url({ protocol: /^https?$/ }).default("https://router.project-osrm.org"),
    /**
     * Fuel stations near a fill-up (on an explicit search only): any Overpass API endpoint. The
     * public instance (default) is for development and light use; self-host Overpass (free, open
     * source) for real traffic.
     */
    STATION_SEARCH_URL: z
      .url({ protocol: /^https?$/ })
      .default("https://overpass-api.de/api/interpreter"),
    /**
     * The assistant (M9): the RAG service that answers questions from owner's manuals, without a
     * path (e.g. http://localhost:3000). Unset, the assistant is off and the rest of the app works.
     */
    RAG_API_URL: z.url({ protocol: /^https?$/ }).optional(),
    /** A RAG app key with the `query` scope (sent as x-api-key); none for a RAG service in local mode. */
    RAG_API_KEY: z.string().optional(),
    RAG_MANUALS_COLLECTION: z.string().default("manuals"),
    /** Answers are written by an LLM: a slow CPU model can take minutes. */
    RAG_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600_000).default(120_000),

    /**
     * Where document files live. `local` (the default outside production) keeps them on disk under
     * STORAGE_LOCAL_DIR and serves them through the API. Production needs a private bucket, or
     * local storage with STORAGE_LOCAL_PERSISTENT=true (a self-hosted server whose
     * STORAGE_LOCAL_DIR is a persistent, backed-up volume).
     */
    STORAGE_PROVIDER: z.enum(["local", "r2", "s3"]).optional(),
    STORAGE_BUCKET: z.string().optional(),
    STORAGE_REGION: z.string().optional(),
    STORAGE_ACCESS_KEY: z.string().optional(),
    STORAGE_SECRET_KEY: z.string().optional(),
    /** The bucket's S3 endpoint, e.g. https://<account>.r2.cloudflarestorage.com. */
    STORAGE_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    STORAGE_LOCAL_DIR: z.string().default(".storage"),
    /** Production only: confirms STORAGE_LOCAL_DIR survives redeploys (a mounted volume). */
    STORAGE_LOCAL_PERSISTENT: flag.default(false),
    /** The API's own origin as browsers reach it, for local upload and download links. */
    STORAGE_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),

    /**
     * Web Push (VAPID). All three or none: without them, push is off and the inbox works as
     * before. Generate a pair with `npx web-push generate-vapid-keys`.
     */
    PUSH_VAPID_PUBLIC_KEY: z.string().optional(),
    PUSH_VAPID_PRIVATE_KEY: z.string().optional(),
    /** Who push services can contact about this sender: a mailto: or https: URL. */
    PUSH_CONTACT: z
      .string()
      .regex(/^(mailto:|https:\/\/)/, "must be a mailto: or https:// URL")
      .optional(),
    /** Shared with the scheduled job that sends pushes (POST /internal/notifications/dispatch). */
    DISPATCH_SECRET: z.string().min(32, "must be at least 32 characters").optional(),

    /**
     * Transactional email: verification codes, password-reset links, security notices. `resend`
     * sends through Resend's API; `local` writes each message to EMAIL_LOCAL_DIR instead
     * (development and tests). Without a provider (production's default) the API runs, but
     * sign-up and password reset answer that email isn't set up.
     */
    EMAIL_PROVIDER: z.enum(["resend", "local"]).optional(),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM_NAME: z.string().max(64).default("AutoMate"),
    /** On a domain verified in Resend, e.g. no-reply@mail.example.in. */
    EMAIL_FROM_ADDRESS: z.email().optional(),
    EMAIL_REPLY_TO: z.email().optional(),
    EMAIL_LOCAL_DIR: z.string().default(".mail"),
    /** Where email links open (password reset, "Open AutoMate"). Defaults to the first FRONTEND_URL. */
    APP_WEB_URL: z.url({ protocol: /^https?$/ }).optional(),
    /**
     * The API's public address without a path, e.g. https://automate-api.onrender.com. The daily
     * reminder email's one-click unsubscribe header (RFC 8058) points here; it must be https, and
     * without it the header is left out (the unsubscribe link in the email still works).
     */
    APP_API_URL: z.url({ protocol: /^https?$/ }).optional(),
    /**
     * The MCP server (docs/mcp/overview.md): AI clients and automations reach AutoMate at
     * /<API_PREFIX>/<API_VERSION>/mcp. Off by default. Its public address is APP_API_URL, which
     * production needs, as https.
     */
    MCP_ENABLED: flag.default(false),
    /** A tool call taking longer is answered with a timeout. */
    MCP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
    /** Refuse new passwords known from data breaches (Have I Been Pwned). Default: on, except tests. */
    PASSWORD_BREACH_CHECK: flag.optional(),

    /**
     * The performance dashboard (express-performance-toolkit) at /<API_PREFIX>/ept: response times,
     * slow and failing routes, memory and CPU. Both or neither: unset, it isn't installed at all.
     */
    PERF_DASHBOARD_USER: z.string().max(64).optional(),
    PERF_DASHBOARD_PASSWORD: z.string().min(16, "must be at least 16 characters").optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.FRONTEND_URL.includes("*")) {
      ctx.addIssue({
        code: "custom",
        path: ["FRONTEND_URL"],
        message: "wildcard origin is not allowed in production",
      });
    }
    if (
      env.NODE_ENV === "production" &&
      env.STORAGE_PROVIDER === "local" &&
      !env.STORAGE_LOCAL_PERSISTENT
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["STORAGE_PROVIDER"],
        message:
          "local storage in production needs STORAGE_LOCAL_PERSISTENT=true and a persistent volume at STORAGE_LOCAL_DIR (otherwise files are lost on redeploy)",
      });
    }
    if (env.NODE_ENV === "production" && env.EMAIL_PROVIDER === "local") {
      ctx.addIssue({
        code: "custom",
        path: ["EMAIL_PROVIDER"],
        message: "local only writes emails to files; use resend in production",
      });
    }
    if (
      env.NODE_ENV === "production" &&
      env.MCP_ENABLED &&
      !env.APP_API_URL?.startsWith("https://")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["APP_API_URL"],
        message: "MCP_ENABLED in production needs the API's public https address",
      });
    }
    if (env.EMAIL_PROVIDER === "resend") {
      for (const key of ["RESEND_API_KEY", "EMAIL_FROM_ADDRESS"] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: "required when EMAIL_PROVIDER is resend",
          });
        }
      }
    }
    const push = [env.PUSH_VAPID_PUBLIC_KEY, env.PUSH_VAPID_PRIVATE_KEY, env.PUSH_CONTACT];
    if (push.some(Boolean) && !push.every(Boolean)) {
      ctx.addIssue({
        code: "custom",
        path: ["PUSH_VAPID_PUBLIC_KEY"],
        message: "PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY and PUSH_CONTACT go together",
      });
    }
    if (!env.PERF_DASHBOARD_USER !== !env.PERF_DASHBOARD_PASSWORD) {
      ctx.addIssue({
        code: "custom",
        path: ["PERF_DASHBOARD_USER"],
        message: "PERF_DASHBOARD_USER and PERF_DASHBOARD_PASSWORD go together",
      });
    }
    if (env.STORAGE_PROVIDER === "r2" || env.STORAGE_PROVIDER === "s3") {
      for (const key of STORAGE_KEYS) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: "required when STORAGE_PROVIDER is r2 or s3",
          });
        }
      }
    }
  })
  .transform((env) => {
    const isProduction = env.NODE_ENV === "production";
    return {
      ...env,
      LOG_LEVEL: env.LOG_LEVEL ?? (isProduction ? "info" : "debug"),
      // Swagger is never public in production unless explicitly enabled.
      SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? !isProduction,
      // Without a bucket, development and tests keep files on disk; production has no uploads.
      STORAGE_PROVIDER: env.STORAGE_PROVIDER ?? (isProduction ? undefined : ("local" as const)),
      STORAGE_PUBLIC_URL: env.STORAGE_PUBLIC_URL ?? `http://localhost:${env.PORT}`,
      EMAIL_PROVIDER: env.EMAIL_PROVIDER ?? (isProduction ? undefined : ("local" as const)),
      APP_WEB_URL:
        env.APP_WEB_URL ??
        env.FRONTEND_URL.find((origin) => origin !== "*") ??
        "http://localhost:5173",
      // Tests make no outside calls.
      PASSWORD_BREACH_CHECK: env.PASSWORD_BREACH_CHECK ?? env.NODE_ENV !== "test",
    };
  });

export type Env = z.output<typeof envSchema>;

/**
 * Used by ConfigModule to validate process.env (plus .env) once at startup.
 * Blank values count as unset, so `KEY=` in .env falls back to the default.
 * Error messages name the variable, never its value.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const present = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ""));
  const result = envSchema.safeParse(present);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
