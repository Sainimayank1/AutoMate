import { MCP_SCOPE_NAMES, type McpScope } from "@automate/shared";
import type { AuthInfo } from "@modelcontextprotocol/server";

/**
 * Who an MCP request acts for. Only ever built from a verified token, or by our own code for the
 * in-process client: nothing in it comes from tool arguments.
 */
export interface McpIdentity {
  userId: string;
  /** The connected app or service credential; "internal" for AutoMate's own assistant. */
  connectionId: string;
  clientName: string;
  scopes: McpScope[];
}

export const knownScopes = (names: readonly string[]): McpScope[] =>
  MCP_SCOPE_NAMES.filter((scope) => names.includes(scope));

/** The SDK carries an `AuthInfo` to the server factory; the identity rides in `extra`. */
export const toAuthInfo = (identity: McpIdentity, token: string): AuthInfo => ({
  token,
  clientId: identity.connectionId,
  scopes: identity.scopes,
  extra: { identity },
});

export function identityOf(authInfo: AuthInfo | undefined): McpIdentity {
  const identity = authInfo?.extra?.identity as McpIdentity | undefined;
  // The guard always sets it; without it nothing may run.
  if (!identity) throw new Error("MCP request without an identity");
  return identity;
}
