import { createHash, randomBytes } from "node:crypto";

/** 256 random bits, URL-safe: refresh tokens and password-reset links. */
export const newToken = () => randomBytes(32).toString("base64url");

/** High-entropy tokens are stored as a plain SHA-256: guessing one is hopeless either way. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");
