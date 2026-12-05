import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";

import {
  PROXY_CLIENT_IP_HEADER,
  PROXY_SECRET_HEADER,
  proxyClientIpMiddleware,
} from "./proxy-client-ip.middleware";

const SECRET = "s".repeat(32);
const CLOUDFLARE = "104.16.0.1";
const middleware = proxyClientIpMiddleware(SECRET);

/** Like Express: `ip` is a getter on the prototype (what `trust proxy` resolves). */
function ipAfter(headers: Record<string, string>): string {
  const req = Object.create(
    {
      get ip() {
        return CLOUDFLARE;
      },
    },
    { headers: { value: headers } },
  ) as Request;
  middleware(req, {} as Response, () => undefined);
  return req.ip!;
}

describe("proxyClientIpMiddleware", () => {
  it("uses the proxy's client address when the secret matches", () => {
    expect(
      ipAfter({ [PROXY_SECRET_HEADER]: SECRET, [PROXY_CLIENT_IP_HEADER]: "203.0.113.7" }),
    ).toBe("203.0.113.7");
    expect(
      ipAfter({ [PROXY_SECRET_HEADER]: SECRET, [PROXY_CLIENT_IP_HEADER]: "2001:db8::1" }),
    ).toBe("2001:db8::1");
  });

  it("ignores the address without the right secret", () => {
    expect(ipAfter({ [PROXY_CLIENT_IP_HEADER]: "203.0.113.7" })).toBe(CLOUDFLARE);
    expect(
      ipAfter({ [PROXY_SECRET_HEADER]: "x".repeat(32), [PROXY_CLIENT_IP_HEADER]: "203.0.113.7" }),
    ).toBe(CLOUDFLARE);
    expect(
      ipAfter({ [PROXY_SECRET_HEADER]: "short", [PROXY_CLIENT_IP_HEADER]: "203.0.113.7" }),
    ).toBe(CLOUDFLARE);
  });

  it("ignores a value that isn't an IP address", () => {
    expect(ipAfter({ [PROXY_SECRET_HEADER]: SECRET, [PROXY_CLIENT_IP_HEADER]: "" })).toBe(
      CLOUDFLARE,
    );
    expect(
      ipAfter({ [PROXY_SECRET_HEADER]: SECRET, [PROXY_CLIENT_IP_HEADER]: "1.2.3.4, 5.6.7.8" }),
    ).toBe(CLOUDFLARE);
  });
});
