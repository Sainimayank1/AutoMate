import { createHash } from "node:crypto";

import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

const RANGE_URL = "https://api.pwnedpasswords.com/range/";
const TIMEOUT_MS = 3000;

/**
 * Checks a new password against Have I Been Pwned's list of breached passwords without revealing
 * it: only the first 5 characters of its SHA-1 leave the server (k-anonymity) and the reply is
 * padded. When the service is down or slow the password is let through: it's advice, not
 * something sign-up should depend on.
 */
@Injectable()
export class PwnedPasswordsService {
  private readonly logger = new Logger(PwnedPasswordsService.name);
  private readonly enabled: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.enabled = config.get("PASSWORD_BREACH_CHECK", { infer: true });
  }

  async isBreached(password: string): Promise<boolean> {
    if (!this.enabled) return false;
    // SHA-1 only because the range API is keyed by it; the hash is never stored.
    const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
    try {
      const response = await fetch(`${RANGE_URL}${hash.slice(0, 5)}`, {
        headers: { "Add-Padding": "true" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const suffix = hash.slice(5);
      return (await response.text()).split("\n").some((line) => {
        const [candidate, count] = line.trim().split(":");
        // Padding lines have a count of 0.
        return candidate === suffix && Number(count) > 0;
      });
    } catch (error) {
      this.logger.warn({ err: error }, "Breached-password check skipped");
      return false;
    }
  }
}
