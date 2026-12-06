const text = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * Where signing in returns to: the page that sent the user to sign in, query and hash included
 * (a quick-add link's vehicle and category), and only when it's a path on this site.
 */
export function returnTo(from: unknown): string {
  const { pathname, search, hash } = (from ?? {}) as Record<string, unknown>;
  const path = text(pathname);
  // "//host" and "/\host" are read by browsers as another site.
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return "/dashboard";
  return `${path}${text(search)}${text(hash)}`;
}
