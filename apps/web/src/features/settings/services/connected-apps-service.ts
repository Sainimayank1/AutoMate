import type {
  ApproveAuthorizationValues,
  AuthorizationPreview,
  ConnectedApp,
  ConnectedAppsConfig,
  CreateServiceCredentialInput,
  PaginationQuery,
  ServiceCredential,
} from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";

/** Apps connected over MCP (docs/mcp/authentication.md). All of it needs a connection. */
export const connectedAppsService = {
  config: () => request<ConnectedAppsConfig>({ url: "/connected-apps/config" }),
  list: (params: Partial<PaginationQuery>) =>
    requestPage<ConnectedApp>({ url: "/connected-apps", params }),
  disconnect: (id: string) => request<void>({ method: "DELETE", url: `/connected-apps/${id}` }),
  createCredential: (values: CreateServiceCredentialInput) =>
    request<ServiceCredential>({
      method: "POST",
      url: "/connected-apps/credentials",
      data: values,
    }),
  /** The app's request exactly as it came in the address; the API checks it. */
  preview: (asked: Record<string, string>) =>
    request<AuthorizationPreview>({
      method: "POST",
      url: "/connected-apps/authorizations/preview",
      data: asked,
    }),
  approve: (asked: Record<string, string>, scopes: ApproveAuthorizationValues["scopes"]) =>
    request<{ redirectUrl: string }>({
      method: "POST",
      url: "/connected-apps/authorizations",
      data: { request: asked, scopes },
    }),
};
