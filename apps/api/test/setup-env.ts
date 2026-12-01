import { tmpdir } from "node:os";
import { join } from "node:path";

// Loaded by vitest before any test file, so AppModule's env validation sees these values.
process.env.LOG_LEVEL = "silent";
process.env.JWT_ACCESS_SECRET = "test-access-secret-".padEnd(48, "x");
// Emails become files that tests read codes from (support/accounts.ts).
process.env.EMAIL_PROVIDER = "local";
process.env.EMAIL_LOCAL_DIR = join(tmpdir(), "automate-e2e-mail");
