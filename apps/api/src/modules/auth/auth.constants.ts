export const JWT_ALGORITHM = "HS256";
export const JWT_ISSUER = "automate-api";
export const JWT_AUDIENCE = "automate-web";

/**
 * Access tokens last 2 hours; the refresh cookie renews them. Revoking still takes effect at once:
 * every request checks the token's session in the database.
 */
export const ACCESS_TOKEN_TTL_SECONDS = 2 * 60 * 60;

/** httpOnly cookie holding the opaque refresh token. Scoped to the /auth routes. */
export const REFRESH_COOKIE_NAME = "automate_rt";

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Refresh sessions: sliding 30 days, renewed on every refresh. Without "Keep me signed in" the
 * cookie is a browser-session cookie, so it also ends when the browser closes.
 */
export const SESSION_TTL_MS = 30 * DAY_MS;

/** Per IP, per route. Login and registration are password-guessing and account-creation targets. */
export const CREDENTIALS_RATE_LIMIT = { default: { limit: 10, ttl: 60_000 } };
export const REFRESH_RATE_LIMIT = { default: { limit: 30, ttl: 60_000 } };

export const BREACHED_PASSWORD_MESSAGE =
  "This password has appeared in a data breach. Choose a different one.";
export const INVALID_CREDENTIALS_MESSAGE = "Incorrect email or password.";
export const SESSION_EXPIRED_MESSAGE = "Your session has expired. Please sign in again.";
