/**
 * Cloudflare Pages Function (optional): serves the API under the web app's own origin at /api/*,
 * so the refresh cookie is first-party and Safari, which blocks third-party cookies, keeps the
 * session. Off until API_ORIGIN is set in the Pages project (docs/architecture/deployment.md §2a).
 * Pages only looks for `functions/` at the project root, hence this folder at the repo root.
 */
interface Env {
  /** The API's origin, without a path, e.g. https://automate-api.onrender.com */
  API_ORIGIN?: string;
  /** The API's PROXY_SECRET, so the API trusts the client address sent below. */
  PROXY_SECRET?: string;
}

interface Context {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}

export async function onRequest({ request, env, next }: Context): Promise<Response> {
  if (!env.API_ORIGIN) return next();
  // Without it the API would rate-limit every user as one Cloudflare address.
  if (!env.PROXY_SECRET) return new Response("API proxy: PROXY_SECRET is not set", { status: 500 });
  const url = new URL(request.url);
  const upstream = new Request(new URL(url.pathname + url.search, env.API_ORIGIN), request);
  // Always overwritten, so a caller can't pick its own address.
  upstream.headers.set("x-client-ip", request.headers.get("cf-connecting-ip") ?? "");
  upstream.headers.set("x-proxy-secret", env.PROXY_SECRET);
  return fetch(upstream, { redirect: "manual" });
}
