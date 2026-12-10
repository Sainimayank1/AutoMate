import {
  type ApiSuccessResponse,
  type AuthSession,
  type Page,
  PAGE_SIZE_MAX,
  type PageMeta,
} from "@automate/shared";
import axios, {
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
  isAxiosError,
} from "axios";

import { isRetryableError, normalizeApiError } from "@/lib/api-error";
import { env, offlineEnabled } from "@/lib/env";
import { offlineAccount } from "@/lib/offline/accounts";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";

/**
 * The single HTTP client. Feature services use `request` (or this client for
 * envelope `meta` and file downloads); components never call it directly.
 * Every rejected request becomes an ApiError.
 */
export const apiClient = axios.create({
  baseURL: env.VITE_API_BASE_URL,
  timeout: 15_000,
  headers: { Accept: "application/json" },
  // Sends the httpOnly refresh cookie, which is cross-origin in development (:5173 → :3000).
  withCredentials: true,
});

type RetryableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

/**
 * The public auth routes report their own 401s (wrong password, dead cookie); they must never
 * trigger a refresh. Signed-in routes under /auth (sessions, password, logout-all) still do.
 */
const PUBLIC_AUTH_ROUTE =
  /^\/auth\/(login|register|refresh|logout|verify-email|resend-verification|forgot-password|reset-password)$/;
const isAuthRoute = (url: string | undefined) => PUBLIC_AUTH_ROUTE.test(url ?? "");

apiClient.interceptors.request.use((config) => {
  const token = useSessionStore.getState().session?.accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** No response at all, or the host's gateway answering for an API that's down or waking up. */
const NO_ANSWER = new Set([null, 502, 503, 504]);

apiClient.interceptors.response.use(
  (response) => {
    if (offlineEnabled()) useConnectivityStore.getState().answered();
    return response;
  },
  async (error: unknown) => {
    const apiError = normalizeApiError(error);
    const config = isAxiosError(error) ? (error.config as RetryableConfig | undefined) : undefined;
    if (offlineEnabled()) {
      const connectivity = useConnectivityStore.getState();
      if (NO_ANSWER.has(apiError.status)) connectivity.noAnswer();
      else connectivity.answered();
    }

    // Expired access token: refresh once, then replay the request with the new token.
    if (apiError.status === 401 && config && !config._retried && !isAuthRoute(config.url)) {
      config._retried = true;
      if (await refreshSession()) return apiClient.request(config);
    }
    return Promise.reject(apiError);
  },
);

/**
 * Calls the API and returns the envelope's `data`.
 * e.g. `request<Vehicle[]>({ url: "/vehicles" })`, `request<void>({ method: "DELETE", url })`.
 */
export async function request<TData>(config: AxiosRequestConfig): Promise<TData> {
  const response = await apiClient.request<ApiSuccessResponse<TData>>(config);
  return response.data.data; // a 204 has no body: TData should be void
}

/** One page of a list endpoint: its items plus the envelope's page `meta` (api-conventions.md §2). */
export async function requestPage<TItem>(config: AxiosRequestConfig): Promise<Page<TItem>> {
  const response = await apiClient.request<ApiSuccessResponse<TItem[], PageMeta>>(config);
  const { data: items, meta } = response.data;
  if (!meta) throw new Error(`${config.url ?? "List"} returned no page meta`);
  return { items, meta };
}

/** Every page of a list, for small sets the UI needs whole (e.g. the vehicle switcher). */
export async function requestAllPages<TItem>(config: AxiosRequestConfig): Promise<TItem[]> {
  const items: TItem[] = [];
  for (let page = 1; ; page++) {
    const result = await requestPage<TItem>({
      ...config,
      params: { ...(config.params as object), page, pageSize: PAGE_SIZE_MAX },
    });
    items.push(...result.items);
    if (page >= result.meta.totalPages) return items;
  }
}

let refreshing: Promise<boolean> | null = null;

/**
 * Tabs share one refresh cookie and the server rotates it on every refresh, so two tabs refreshing
 * at once (e.g. a restored browser session) would knock each other out. A Web Lock makes tabs take
 * turns: each refreshes with the cookie the previous one left.
 */
function oneTabAtATime<T>(task: () => Promise<T>): Promise<T> {
  return typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("automate:auth-refresh", task)
    : task();
}

/**
 * Trades the refresh cookie for a new session, or marks the user signed out.
 * Runs on page load and after a 401. Concurrent callers in this tab share one request, and
 * other tabs wait their turn (see `oneTabAtATime`): the server rotates the cookie each time.
 *
 * With offline support on, no answer (no network, the API down or waking) isn't a "no": a
 * "Keep me signed in" account on this device carries on offline until the server can be asked.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= oneTabAtATime(() => request<AuthSession>({ method: "POST", url: "/auth/refresh" }))
    .then(({ user, accessToken, persistent }) => {
      useSessionStore.getState().setSession({ user, accessToken, persistent });
      return true;
    })
    .catch(async (error: unknown) => {
      const account = offlineEnabled() && isRetryableError(error) ? await offlineAccount() : null;
      if (account) useSessionStore.getState().setOffline(account.profile);
      else useSessionStore.getState().clearSession();
      return false;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}
