/** Desktop editors that register their own link scheme. Anything else must be https or loopback. */
const APP_SCHEMES = new Set(["cursor:", "vscode:", "vscode-insiders:"]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const parse = (value: string) => (URL.canParse(value) ? new URL(value) : null);
const isLoopback = (url: URL) => url.protocol === "http:" && LOOPBACK.has(url.hostname);

/**
 * Whether an app may ask to be called back here. The browser is sent to this address with the code,
 * so `javascript:` and the like must never pass.
 */
export function isAllowedRedirect(value: string): boolean {
  const url = parse(value);
  if (!url || url.hash || value.includes("#") || url.username || url.password) return false;
  return url.protocol === "https:" || isLoopback(url) || APP_SCHEMES.has(url.protocol);
}

/** Exact match, except a loopback address's port, which desktop apps pick each time (RFC 8252 §7.3). */
export function matchesRedirect(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  const [a, b] = [parse(registered), parse(requested)];
  if (!a || !b || !isLoopback(a) || !isLoopback(b) || !isAllowedRedirect(requested)) return false;
  return a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}

export function withParams(uri: string, params: Record<string, string | undefined>): string {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.href;
}
