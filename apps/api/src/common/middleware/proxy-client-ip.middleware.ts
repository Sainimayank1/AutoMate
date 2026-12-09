import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import type { NextFunction, Request, Response } from "express";

export const PROXY_SECRET_HEADER = "x-proxy-secret";
export const PROXY_CLIENT_IP_HEADER = "x-client-ip";

/**
 * Behind a same-site proxy (the maintainers run a Cloudflare Pages Function, kept on the
 * `production` branch) every request comes from the proxy, so rate limits would lump all users
 * together. A request carrying the shared secret gets the client address the proxy saw; any other
 * request keeps the `trust proxy` one.
 */
export function proxyClientIpMiddleware(secret: string) {
  const expected = Buffer.from(secret);
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers[PROXY_SECRET_HEADER];
    const given = Buffer.from(typeof header === "string" ? header : "");
    const ip = req.headers[PROXY_CLIENT_IP_HEADER];
    if (
      given.length === expected.length &&
      timingSafeEqual(given, expected) &&
      typeof ip === "string" &&
      isIP(ip)
    ) {
      // Shadows Express's `req.ip` getter for this request only.
      Object.defineProperty(req, "ip", { value: ip });
    }
    next();
  };
}
