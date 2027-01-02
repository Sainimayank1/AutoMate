import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";

/**
 * Connected apps (docs/mcp/overview.md): AI clients and automations that reach AutoMate through its
 * MCP server. What each may do is a list of scopes the user agreed to; the user's own role on each
 * vehicle still applies on top.
 */
export const MCP_SCOPES = {
  "automate.vehicles.read": { label: "See your vehicles and who shares them", write: false },
  "automate.vehicles.update": { label: "Change vehicle details", write: true },
  "automate.vehicles.manage": { label: "Add, archive and delete vehicles", write: true },
  "automate.members.manage": { label: "Invite, change and remove people on vehicles", write: true },
  "automate.ownership.transfer": { label: "Offer your vehicles to a new owner", write: true },
  "automate.fuel.read": { label: "See fill-ups and mileage", write: false },
  "automate.fuel.write": { label: "Add, change and delete fill-ups", write: true },
  "automate.expenses.read": { label: "See expenses", write: false },
  "automate.expenses.write": { label: "Add, change and delete expenses", write: true },
  "automate.finance.read": {
    label: "See loans, recurring payments and budgets",
    write: false,
  },
  "automate.finance.write": {
    label: "Add, change and delete loans, recurring payments and budgets, and record payments",
    write: true,
  },
  "automate.maintenance.read": {
    label: "See service history, schedules, inspections, parts and workshops",
    write: false,
  },
  "automate.maintenance.write": { label: "Add, change and delete service records", write: true },
  "automate.maintenance.manage": {
    label: "Add, change and delete service schedules, inspections, parts and workshops",
    write: true,
  },
  "automate.trips.read": { label: "See trips and trip plans", write: false },
  "automate.trips.write": { label: "Add, change and delete trips and trip plans", write: true },
  "automate.documents.read": { label: "See document details and expiry, not files", write: false },
  "automate.documents.write": {
    label: "Add, change and delete documents with their files",
    write: true,
  },
  "automate.documents.files": { label: "Open document files", write: false },
  "automate.diagnostics.read": { label: "See saved OBD scans and fault codes", write: false },
  "automate.reminders.write": { label: "Add, change and delete your reminders", write: true },
  "automate.analytics.read": {
    label: "See dashboards, reminders, activity and total costs",
    write: false,
  },
} as const satisfies Record<string, { label: string; write: boolean }>;
export type McpScope = keyof typeof MCP_SCOPES;
/** Ticked for the user on the consent page: reading, except the papers themselves. */
export const isPreselectedScope = (scope: McpScope) =>
  !MCP_SCOPES[scope].write && scope !== "automate.documents.files";
export const MCP_SCOPE_NAMES = Object.keys(MCP_SCOPES) as McpScope[];

const scopes = z
  .array(z.enum(MCP_SCOPE_NAMES))
  .min(1, "Choose at least one permission")
  .transform((list) => [...new Set(list)]);

/**
 * The OAuth 2.1 authorization request, as the app put it in the consent page's address. Names are
 * the protocol's. PKCE with S256 is required.
 */
export const authorizationRequestSchema = z.object({
  response_type: z.literal("code"),
  client_id: z.uuid(),
  redirect_uri: z.string().min(1).max(2000),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal("S256"),
  scope: z.string().max(2000).optional(),
  state: z.string().max(2000).optional(),
  resource: z.string().max(2000).optional(),
});
export type AuthorizationRequest = z.output<typeof authorizationRequestSchema>;

/** `POST /connected-apps/authorizations`: the user agreed, to these permissions only. */
export const approveAuthorizationSchema = z.object({
  request: authorizationRequestSchema,
  scopes,
});
export type ApproveAuthorizationValues = z.output<typeof approveAuthorizationSchema>;

/** What the consent page shows. The name is the app's own claim; the address is where it leads. */
export interface AuthorizationPreview {
  appName: string;
  /** Where the user is sent back to, e.g. "claude.ai". */
  redirectHost: string;
  scopes: McpScope[];
  /** Where "Cancel" leads: the app is told the user said no. */
  cancelUrl: string;
}

export const SERVICE_CREDENTIAL_MAX_DAYS = 365;

/** `POST /connected-apps/credentials`: machine-to-machine access to the user's own account. */
export const createServiceCredentialSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60, "Use 60 characters or fewer"),
  scopes,
  expiresInDays: z.number().int().min(1).max(SERVICE_CREDENTIAL_MAX_DAYS).default(90),
});
export type CreateServiceCredentialInput = z.input<typeof createServiceCredentialSchema>;
export type CreateServiceCredentialValues = z.output<typeof createServiceCredentialSchema>;

export const connectedAppListQuerySchema = paginationQuerySchema;

export interface ConnectedApp {
  id: string;
  name: string;
  /** APP: connected through the consent page. SERVICE: a credential the user made. */
  kind: "APP" | "SERVICE";
  scopes: McpScope[];
  createdAt: string;
  /** Null until first used. */
  lastUsedAt: string | null;
  /** An app's moves on with use; a service credential's is fixed. */
  expiresAt: string;
}

/** The secret is only in this answer. */
export interface ServiceCredential extends ConnectedApp {
  clientSecret: string;
}

export interface ConnectedAppsConfig {
  /** Off (`MCP_ENABLED`): nothing can connect; existing connections can still be removed. */
  enabled: boolean;
  /** The address to give an MCP client. */
  serverUrl: string;
}
