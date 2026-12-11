import { randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { type APIRequestContext, expect, type Page } from "@playwright/test";

/** The API the web app talks to (the dev API locally, the started one in CI). */
export const API = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";
const ORIGIN = process.env.E2E_BASE_URL ?? "http://localhost:5173";
/** Where that API's local email provider writes (its EMAIL_LOCAL_DIR, relative to apps/api). */
const MAIL_DIR =
  process.env.E2E_MAIL_DIR ?? fileURLToPath(new URL("../../api/.mail", import.meta.url));

/** The 6-digit code in the newest email to `email`, from the API's local outbox. */
export async function latestCode(email: string): Promise<string> {
  const suffix = `-${email.toLowerCase().replace(/[^a-z0-9@._-]/g, "_")}.txt`;
  let code: string | undefined;
  await expect
    .poll(async () => {
      const files = (await readdir(MAIL_DIR).catch(() => [] as string[]))
        .filter((name) => name.endsWith(suffix))
        .sort();
      const last = files.at(-1);
      code = last && /\b(\d{6})\b/.exec(await readFile(join(MAIL_DIR, last), "utf8"))?.[1];
      return code;
    }, `a code emailed to ${email} in ${MAIL_DIR}`)
    .toBeTruthy();
  return code!;
}

export type Account = {
  name: string;
  email: string;
  password: string;
  call: <T>(method: string, url: string, body?: object) => Promise<T>;
};

/**
 * A fresh, verified account made through the API (register, then the emailed code), with a caller
 * for setting up its data quickly. Pass a page's `request` (or a context's): verifying stores the
 * session cookie in that browser, so it opens the app signed in. The API allows 10 registrations
 * a minute per address; a 429 waits and tries again.
 */
export async function signUp(request: APIRequestContext, name: string): Promise<Account> {
  const id = randomBytes(5).toString("hex");
  const email = `e2e-${id}@automate.test`;
  const password = `Drive${id}9`;
  let res = await register(request, { name, email, password, acceptedTerms: true });
  for (let attempt = 0; res.status() === 429 && attempt < 6; attempt++) {
    // Wait as long as the API asks (its window is a minute), then try again.
    const headers = res.headers();
    const wait = Number(headers["retry-after"] ?? headers["x-ratelimit-reset"] ?? 10);
    await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(wait, 1), 60) * 1000));
    res = await register(request, { name, email, password, acceptedTerms: true });
  }
  expect(res.ok(), await res.text()).toBe(true);
  const verified = await request.post(`${API}/auth/verify-email`, {
    headers: { origin: ORIGIN },
    data: { email, otp: await latestCode(email) },
  });
  expect(verified.ok(), await verified.text()).toBe(true);
  const token = ((await verified.json()) as { data: { accessToken: string } }).data.accessToken;
  return { name, email, password, call: caller(request, token) };
}

/** Calls the API as the session the token belongs to. */
const caller =
  (request: APIRequestContext, token: string): Account["call"] =>
  async <T>(method: string, url: string, data?: object) => {
    const reply = await request.fetch(`${API}${url}`, {
      method,
      headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
      data,
    });
    expect(reply.ok(), `${method} ${url}: ${await reply.text()}`).toBe(true);
    return reply.status() === 204 ? (undefined as T) : ((await reply.json()) as { data: T }).data;
  };

const register = (request: APIRequestContext, data: object) =>
  request.post(`${API}/auth/register`, { headers: { origin: ORIGIN }, data });

/** A Victoris with a unique plate (and one full-tank fill-up) in the account. */
export async function addVehicle(account: Account) {
  const plate = `HR26EV${Math.floor(1000 + Math.random() * 8999)}`;
  const vehicle = await account.call<{ id: string; registrationNumber: string }>(
    "POST",
    "/vehicles",
    {
      make: "Maruti Suzuki",
      model: "Victoris",
      variant: "LXI",
      manufacturingYear: 2025,
      category: "SUV",
      registrationNumber: plate,
      fuelType: "PETROL",
      transmission: "MANUAL",
      ownershipType: "OWNED",
      odometerKm: 8000,
    },
  );
  await account.call("POST", `/vehicles/${vehicle.id}/fuel-entries`, {
    filledAt: new Date(Date.now() - 3 * 864e5).toISOString(),
    odometerKm: 8300,
    fuelType: "PETROL",
    quantity: "30",
    pricePerUnit: "104.32",
    totalAmount: "3129.60",
    isFullTank: true,
  });
  return vehicle;
}

/** The first match a person can see (phones hide the sidebar's copy, for example). */
export const visible = (page: Page, text: string | RegExp) =>
  page.getByText(text).filter({ visible: true }).first();

/**
 * Waits until an async check run in the page (PREPARED, KEPT) holds. Not `waitForFunction`: it
 * takes the pending promise for a true value and returns at once.
 */
export const until = (
  page: Page,
  check: (arg: string) => Promise<boolean>,
  arg = "",
  timeout = 60_000,
) => expect.poll(() => page.evaluate(check, arg), { timeout }).toBe(true);

/** The service worker controls the page (it can open offline). */
export const CONTROLLED = () => navigator.serviceWorker.controller !== null;

/** True once the warm-up has finished and kept its full copies (offline.md §5). */
export const PREPARED = async () => {
  const name = (await indexedDB.databases())
    .map((db) => db.name)
    .find((db) => db?.startsWith("automate-offline:"));
  if (!name) return false;
  return new Promise<boolean>((resolve) => {
    const open = indexedDB.open(name);
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("queries")) {
        db.close();
        return resolve(false);
      }
      const read = db.transaction("queries").objectStore("queries").get("meta-warm-up");
      read.onsuccess = () => {
        db.close();
        resolve(!!read.result);
      };
      read.onerror = () => {
        db.close();
        resolve(false);
      };
    };
  });
};

/**
 * The same account signed in again: through another browser context's `request`, it's another
 * device. Returns the account with a caller for the new session.
 */
export async function signIn(request: APIRequestContext, account: Account): Promise<Account> {
  const reply = await request.post(`${API}/auth/login`, {
    headers: { origin: ORIGIN },
    data: { email: account.email, password: account.password, rememberMe: true },
  });
  expect(reply.ok(), await reply.text()).toBe(true);
  const token = ((await reply.json()) as { data: { accessToken: string } }).data.accessToken;
  return { ...account, call: caller(request, token) };
}

/** True once a query whose key contains `part` is kept on the device (offline.md §5). */
export const KEPT = async (part: string) => {
  const name = (await indexedDB.databases())
    .map((db) => db.name)
    .find((db) => db?.startsWith("automate-offline:"));
  if (!name) return false;
  return new Promise<boolean>((resolve) => {
    const open = indexedDB.open(name);
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("queries")) {
        db.close();
        return resolve(false);
      }
      const keys = db.transaction("queries").objectStore("queries").getAllKeys();
      keys.onsuccess = () => {
        db.close();
        resolve(keys.result.some((key) => String(key).includes(part)));
      };
      keys.onerror = () => {
        db.close();
        resolve(false);
      };
    };
  });
};
