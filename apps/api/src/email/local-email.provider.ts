import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { EmailMessage, EmailProvider } from "./email.provider";

/** Safe in a file name, and still recognisable: "arjun.mehta@example.in". */
export const mailFileName = (to: string) => to.toLowerCase().replace(/[^a-z0-9@._-]/g, "_");

/**
 * Development and tests: each message becomes `<time>-<id>-<to>.html` (open it in a browser) and a
 * `.txt` with the headers and plain text. Nothing leaves the machine; refused in production.
 */
export class LocalEmailProvider implements EmailProvider {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = resolve(dir);
  }

  async send({ to, subject, html, text, headers }: EmailMessage): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const base = join(this.dir, `${Date.now()}-${randomUUID().slice(0, 8)}-${mailFileName(to)}`);
    await writeFile(`${base}.html`, html);
    const extra = Object.entries(headers ?? {}).map(([name, value]) => `\n${name}: ${value}`);
    await writeFile(`${base}.txt`, `To: ${to}\nSubject: ${subject}${extra.join("")}\n\n${text}`);
  }
}
