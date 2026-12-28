import { DEFAULT_REGIONAL, type SessionInfo, type UserPreferences } from "@automate/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it } from "vitest";

import { useRegionalStore } from "@/stores/regional-store";
import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, type MockReply, ok, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

const victoris = testVehicle();
const preferences: UserPreferences = {
  theme: "DARK",
  defaultVehicleId: null,
  fuelLocation: true,
  notifications: {
    enabled: true,
    documents: true,
    maintenance: true,
    payments: true,
    trips: true,
    fuel: true,
    monthlySummary: false,
    email: false,
  },
  quietHours: null,
  reminderTiming: {
    documentDays: [30, 7, 1],
    serviceLeadDays: 30,
    serviceLeadKm: 1000,
    paymentDays: 3,
  },
  regional: DEFAULT_REGIONAL,
  calendarFeed: { enabled: false, createdAt: null, lastAccessedAt: null },
  emailLastSentAt: null,
};
const session = (overrides: Partial<SessionInfo>): SessionInfo => ({
  id: "0190d4a2-0000-7000-8000-00000000a001",
  device: "Chrome on Windows",
  createdAt: "2026-11-01T04:00:00.000Z",
  lastUsedAt: "2026-11-28T04:00:00.000Z",
  persistent: true,
  current: true,
  ...overrides,
});
const phone = session({
  id: "0190d4a2-0000-7000-8000-00000000a002",
  device: "Safari on iPhone",
  current: false,
});

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
function api(routes: Routes) {
  return mockApi((config) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return routes[key]?.(config) ?? fail(404, "NOT_FOUND", "Not found");
  });
}
const base: Routes = {
  "GET /vehicles": () => okPage([victoris]),
  "GET /users/me/preferences": () => ok(preferences),
  "GET /auth/sessions": () => okPage([session({}), phone]),
};
const body = (config?: InternalAxiosRequestConfig) =>
  typeof config?.data === "string" ? (JSON.parse(config.data) as unknown) : config?.data;

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
  useActiveVehicleStore.setState({ activeVehicleId: null });
  useRegionalStore.setState({ regional: DEFAULT_REGIONAL });
});

describe("settings", () => {
  it("saves preferences and reminder switches to the account", async () => {
    const calls = api({
      ...base,
      "PATCH /users/me/preferences": (config) =>
        ok({ ...preferences, ...(body(config) as object) }),
    });
    renderApp("/settings/appearance");
    const user = userEvent.setup();
    // Each setting is on its category's page, reached from the list beside it.
    const go = async (name: string) =>
      user.click(
        within(screen.getByRole("navigation", { name: "Settings" })).getByRole("link", { name }),
      );

    await user.click(await screen.findByRole("radio", { name: "Light" }));
    await go("Notifications");
    await user.click(await screen.findByRole("switch", { name: "Trip reminders" }));
    await go("Vehicles & shortcuts");
    await user.click(await screen.findByRole("switch", { name: "Record fill-up locations" }));
    const patches = () =>
      calls.filter((call) => call.method === "patch" && call.url === "/users/me/preferences");
    await waitFor(() => expect(patches()).toHaveLength(3));
    expect(patches().map(body)).toEqual([
      { theme: "LIGHT" },
      { notifications: { trips: false } },
      { fuelLocation: false },
    ]);
    await go("Region & units");
    expect(await screen.findByText("DD/MM/YYYY")).toBeInTheDocument();
  });

  it("lists every category by group, with the account first, each opening its page", async () => {
    api(base);
    renderApp("/settings");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("link", { name: new RegExp(testUser.name) }));
    expect(await screen.findByRole("heading", { name: "Account", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: testUser.name })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Back to Settings" }));
    const groups = ["You", "App", "Data"].map((name) =>
      within(screen.getByRole("region", { name }))
        .getAllByRole("link")
        .map((link) => link.textContent),
    );
    expect(groups).toEqual([
      [
        "AccountProfile, photo, email and signing out",
        "Security & devicesPassword and signed-in devices",
      ],
      [
        "Region & unitsCurrency, units, date format and time zone",
        "AppearanceDark, light or system theme",
        "Vehicles & shortcutsDefault vehicle, fill-up locations and quick-add links",
        "NotificationsWhat AutoMate reminds you about, push and email",
        "Reminders & calendarReminder timing and the private calendar feed",
      ],
      // The Sync centre is listed only with offline support built in.
      [
        "Connected appsAI apps and scripts that can use your records",
        "Data & privacyBackup, export and what's kept where",
        "AboutBuild and licence",
      ],
    ]);
    await user.click(screen.getByRole("link", { name: /Reminders & calendar/ }));
    expect(await screen.findByRole("heading", { name: "Reminder timing" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Calendar feed" })).toBeInTheDocument();
  });

  it("searches settings by name or keyword and opens one scrolled to it", async () => {
    api(base);
    const router = renderApp("/settings");
    const user = userEvent.setup();

    await user.type(
      await screen.findByRole("searchbox", { name: "Search settings" }),
      "quiet hours",
    );
    expect(screen.getByText("2 settings found")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "You" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Region & units" })).getByRole("link", {
        name: /Time zone/,
      }),
    ).toBeInTheDocument();
    await user.click(
      within(screen.getByRole("region", { name: "Notifications" })).getByRole("link", {
        name: /Quiet hours/,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/notifications"));
    expect(router.state.location.hash).toBe("#quiet-hours");
    // Focus lands on the setting once its preferences have loaded.
    await waitFor(() => expect(document.activeElement).toHaveAttribute("id", "quiet-hours"));
  });

  it("works from the keyboard: arrows, Escape to clear, Enter for the first match", async () => {
    api(base);
    const router = renderApp("/settings");
    const user = userEvent.setup();

    const field = await screen.findByRole("searchbox", { name: "Search settings" });
    await user.type(field, "rupee");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("link", { name: /Currency/ })).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(field).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(field).toHaveValue("");
    expect(screen.getByRole("region", { name: "You" })).toBeInTheDocument();

    await user.type(field, "tyre");
    expect(screen.getByText("No settings match “tyre”")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await user.type(field, "password{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/security"));
    expect(router.state.location.hash).toBe("#password");
  });

  it("says what's kept where, and when this copy was built", async () => {
    api(base);
    renderApp("/settings/data");
    const user = userEvent.setup();

    expect(await screen.findByRole("link", { name: /Backup & export/ })).toHaveAttribute(
      "href",
      "/backup",
    );
    expect(screen.getByRole("link", { name: "Delete your account" })).toHaveAttribute(
      "href",
      "/settings/account#delete-account",
    );
    // Without offline support built in, no copy of the records is mentioned.
    expect(screen.getByText(/recent searches and a few display choices$/)).toBeInTheDocument();

    await user.click(
      within(screen.getByRole("navigation", { name: "Settings" })).getByRole("link", {
        name: "About",
      }),
    );
    expect(await screen.findByText("GNU Affero General Public License v3.0")).toBeInTheDocument();
    expect(screen.getByText(/^\d{2}\/\d{2}\/\d{4}/)).toBeInTheDocument();
  });

  it("previews a new regional format and saves it after confirming the currency", async () => {
    const calls = api({
      ...base,
      "PATCH /users/me/preferences": (config) => {
        const change = body(config) as Pick<UserPreferences, "regional">;
        return ok({ ...preferences, regional: { ...preferences.regional, ...change.regional } });
      },
    });
    renderApp("/settings/region");
    const user = userEvent.setup();

    const heading = await screen.findByRole("heading", { name: "Regional format" });
    const card = within(heading.closest<HTMLElement>("[data-slot=card]")!);
    const save = card.getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();
    expect(card.getByText("No changes")).toBeInTheDocument();
    expect(card.getByText("₹1,25,000.00")).toBeInTheDocument();

    await user.click(card.getByRole("combobox", { name: "Distance" }));
    await user.click(await screen.findByRole("option", { name: "Miles" }));
    await user.click(card.getByRole("combobox", { name: "Currency" }));
    await user.click(await screen.findByRole("option", { name: /^USD/ }));
    expect(card.getByText("7,767.1 mi")).toBeInTheDocument();
    expect(card.getByText("$1,25,000.00")).toBeInTheDocument();

    await user.click(save);
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(
      dialog.getByText(/₹10,000\.00 becomes \$10,000\.00\. AutoMate doesn't convert currencies/),
    ).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Change currency" }));

    const patches = () => calls.filter((call) => call.method === "patch").map(body);
    await waitFor(() =>
      expect(patches()).toEqual([
        { regional: { ...DEFAULT_REGIONAL, distanceUnit: "MI", currency: "USD" } },
      ]),
    );
    await waitFor(() => expect(card.getByRole("button", { name: "Save changes" })).toBeDisabled());
    expect(useRegionalStore.getState().regional.currency).toBe("USD");
  });

  it("picks a time zone by search and resets the draft to India", async () => {
    const calls = api(base);
    renderApp("/settings/region");
    const user = userEvent.setup();

    const heading = await screen.findByRole("heading", { name: "Regional format" });
    const card = within(heading.closest<HTMLElement>("[data-slot=card]")!);
    await user.click(card.getByRole("combobox", { name: "Time zone" }));
    await user.type(await screen.findByLabelText("Search time zones"), "New York");
    await user.click(await screen.findByRole("option", { name: /America\/New_York/ }));
    expect(card.getByText("26/11/2026, 11:00 PM")).toBeInTheDocument();
    expect(card.getByRole("button", { name: "Save changes" })).toBeEnabled();

    // India is offered by its current name, not ICU's "Asia/Calcutta".
    await user.click(card.getByRole("combobox", { name: "Time zone" }));
    await user.type(await screen.findByLabelText("Search time zones"), "Kolkata");
    expect(await screen.findByRole("option", { name: /Asia\/Kolkata/ })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(card.getByRole("button", { name: "Reset to India defaults" }));
    expect(card.getByText("27/11/2026, 9:30 AM")).toBeInTheDocument();
    expect(card.getByText("No changes")).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "patch")).toHaveLength(0);
  });

  it("sets quiet hours and explains when push can't work here", async () => {
    const calls = api({
      ...base,
      "PATCH /users/me/preferences": (config) =>
        ok({ ...preferences, ...(body(config) as object) }),
    });
    renderApp("/settings/notifications");
    const user = userEvent.setup();

    // jsdom has no Push API: the switch is off and says why.
    expect(await screen.findByRole("switch", { name: "Push to this device" })).toBeDisabled();
    expect(screen.getByText("This browser can't receive push notifications.")).toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Quiet hours" }));
    await waitFor(() =>
      expect(calls.filter((call) => call.method === "patch").map(body)).toContainEqual({
        quietHours: { start: "22:00", end: "07:00" },
      }),
    );
    expect(await screen.findByLabelText("From")).toHaveValue("22:00");
  });

  it("saves reminder timing and puts back a value it can't use", async () => {
    let saved = preferences.reminderTiming;
    const calls = api({
      ...base,
      "PATCH /users/me/preferences": (config) => {
        const change = body(config) as Pick<UserPreferences, "reminderTiming">;
        saved = { ...saved, ...change.reminderTiming };
        return ok({ ...preferences, reminderTiming: saved });
      },
    });
    renderApp("/settings/reminders");
    const user = userEvent.setup();

    const payments = await screen.findByLabelText("Recurring payments & EMIs: days before");
    await user.clear(payments);
    await user.type(payments, "5");
    const documents = screen.getByLabelText("Document expiry: days before");
    await user.clear(documents);
    await user.type(documents, "15, 3");
    await user.tab();
    const patches = () => calls.filter((call) => call.method === "patch").map(body);
    await waitFor(() =>
      expect(patches()).toEqual([
        { reminderTiming: { paymentDays: 5 } },
        { reminderTiming: { documentDays: [15, 3] } },
      ]),
    );

    const km = screen.getByLabelText("Service due: km before");
    await user.clear(km);
    await user.type(km, "lots");
    await user.tab();
    expect(km).toHaveValue("1000");
    expect(patches()).toHaveLength(2);
  });

  it("turns every reminder off with the master switch", async () => {
    api({
      ...base,
      "GET /users/me/preferences": () =>
        ok({ ...preferences, notifications: { ...preferences.notifications, enabled: false } }),
    });
    renderApp("/settings/notifications");
    expect(await screen.findByRole("switch", { name: "Service due" })).toBeDisabled();
    expect(screen.getByText("Notifications are off: no reminders at all.")).toBeInTheDocument();
  });

  it("lists signed-in devices and signs another one out", async () => {
    const calls = api({ ...base, [`DELETE /auth/sessions/${phone.id}`]: () => ok(null, 204) });
    renderApp("/settings/security");
    const user = userEvent.setup();

    const devices = within(
      (await screen.findByRole("heading", { name: "Signed-in devices" })).closest("section")!,
    );
    expect(await devices.findByText("This device")).toBeInTheDocument();
    await user.click(devices.getByRole("button", { name: "Sign out Safari on iPhone" }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === "delete" && call.url?.endsWith(phone.id))).toBe(
        true,
      ),
    );
    expect(
      screen.getByRole("button", { name: "Sign out of all other devices" }),
    ).toBeInTheDocument();
  });

  it("deletes the account only with the password and DELETE, then signs out", async () => {
    const calls = api({ ...base, "POST /users/me/delete": () => ok(null, 204) });
    renderApp("/settings/account");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete account" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Password"), "Drive2026safe");
    await user.type(dialog.getByLabelText("Type DELETE to confirm"), "delete");
    await user.click(dialog.getByRole("button", { name: "Delete account" }));
    await waitFor(() =>
      expect(dialog.getByLabelText("Type DELETE to confirm")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(calls.some((call) => call.url === "/users/me/delete")).toBe(false);

    await user.clear(dialog.getByLabelText("Type DELETE to confirm"));
    await user.type(dialog.getByLabelText("Type DELETE to confirm"), "DELETE");
    await user.click(dialog.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(useSessionStore.getState().session).toBeNull());
    expect(body(calls.find((call) => call.url === "/users/me/delete"))).toEqual({
      password: "Drive2026safe",
      confirm: "DELETE",
    });
  });

  it("changes the email only once the code from the new inbox is confirmed", async () => {
    const newEmail = "arjun.new@example.in";
    const calls = api({
      ...base,
      "POST /users/me/email": () => ok({ email: newEmail, sent: true }, 202),
      "POST /users/me/email/confirm": (config) =>
        (body(config) as { otp: string }).otp === "482913"
          ? ok({ ...testUser, email: newEmail })
          : fail(400, "CODE_INVALID", "That code isn't right. 4 tries left."),
    });
    renderApp("/settings/account");
    const user = userEvent.setup();

    expect(await screen.findByText("Verified")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Change email" }));
    let dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Step 1 of 2")).toBeInTheDocument();
    await user.type(dialog.getByLabelText("New email"), newEmail);
    await user.type(dialog.getByLabelText("Current password"), "Drive2026safe");
    await user.click(dialog.getByRole("button", { name: "Send code" }));

    dialog = within(await screen.findByRole("dialog"));
    expect(
      await dialog.findByText(/We sent a 6-digit code to arjun.new@example.in/),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: /Resend code in/ })).toBeDisabled();
    await user.type(dialog.getByLabelText("Verification code"), "000000");
    await user.click(dialog.getByRole("button", { name: "Confirm email" }));
    expect(await dialog.findByText("That code isn't right. 4 tries left.")).toBeInTheDocument();
    expect(useSessionStore.getState().session?.user.email).toBe(testUser.email);

    await user.clear(dialog.getByLabelText("Verification code"));
    await user.type(dialog.getByLabelText("Verification code"), "482 913");
    await user.click(dialog.getByRole("button", { name: "Confirm email" }));
    await waitFor(() => expect(useSessionStore.getState().session?.user.email).toBe(newEmail));
    expect(await screen.findByText(`You now sign in with ${newEmail}.`)).toBeInTheDocument();
    expect(body(calls.find((call) => call.url === "/users/me/email"))).toEqual({
      email: newEmail,
      currentPassword: "Drive2026safe",
    });
  });

  it("turns on the daily email and says when the last one went", async () => {
    const calls = api({
      ...base,
      "PATCH /users/me/preferences": () =>
        ok({
          ...preferences,
          notifications: { ...preferences.notifications, email: true },
          emailLastSentAt: "2026-12-03T02:31:00.000Z",
        }),
    });
    renderApp("/settings/notifications");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("switch", { name: "Daily email" }));
    await waitFor(() =>
      expect(calls.filter((call) => call.method === "patch").map(body)).toEqual([
        { notifications: { email: true } },
      ]),
    );
    expect(await screen.findByText(/^Last sent 03\/12\/2026/)).toBeInTheDocument();
  });

  it("shows a new calendar link once, and turns the feed off after confirming", async () => {
    const token = "k3VbQz0123456789abcdefghijklmnopqrstuvwxyzA";
    let feed: UserPreferences["calendarFeed"] = preferences.calendarFeed;
    const calls = api({
      ...base,
      "GET /users/me/preferences": () => ok({ ...preferences, calendarFeed: feed }),
      "POST /users/me/calendar-feed": () => {
        feed = { enabled: true, createdAt: "2026-12-03T05:00:00.000Z", lastAccessedAt: null };
        return ok({ token, createdAt: feed.createdAt }, 201);
      },
      "DELETE /users/me/calendar-feed": () => {
        feed = preferences.calendarFeed;
        return ok(null, 204);
      },
    });
    renderApp("/settings/reminders");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Create private link" }));
    const link = await screen.findByLabelText("Private calendar link");
    expect((link as HTMLInputElement).value).toMatch(/^https?:\/\/.+\/calendar\/k3VbQz\w+\.ics$/);
    expect(screen.getByText(/It's shown only now/)).toBeInTheDocument();
    expect(await screen.findByText(/not fetched yet/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await navigator.clipboard.readText()).toBe((link as HTMLInputElement).value);

    await user.click(screen.getByRole("button", { name: "Turn off" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByRole("button", { name: "Create private link" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Private calendar link")).not.toBeInTheDocument();
    expect(calls.some((call) => call.method === "delete")).toBe(true);
  });

  it("signs out everywhere after confirming", async () => {
    const calls = api({ ...base, "POST /auth/logout-all": () => ok(null, 204) });
    renderApp("/settings/security");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/this one included/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Sign out everywhere" }));
    await waitFor(() => expect(useSessionStore.getState().session).toBeNull());
    expect(calls.some((call) => call.url === "/auth/logout-all")).toBe(true);
  });
});

describe("quick-add links", () => {
  const quickAddCard = async () => {
    const heading = await screen.findByRole("heading", { name: "Quick-add links" });
    return within(heading.closest<HTMLElement>("[data-slot=card]")!);
  };

  it("builds links for the active or a chosen vehicle, and copies one", async () => {
    api(base);
    renderApp("/settings/vehicles");
    const user = userEvent.setup();
    const card = await quickAddCard();

    const fuel = await card.findByLabelText("Log fuel link");
    expect(fuel).toHaveValue(`${location.origin}/fuel/new`);
    expect(card.getByLabelText("Log parking link")).toHaveValue(
      `${location.origin}/expenses/new?category=parking`,
    );

    await user.click(card.getByRole("combobox", { name: "Vehicle" }));
    await user.click(await screen.findByRole("option", { name: /^Maruti Suzuki Victoris · HR/ }));
    expect(fuel).toHaveValue(`${location.origin}/fuel/new?vehicle=${victoris.id}`);
    expect(card.getByLabelText("Log service link")).toHaveValue(
      `${location.origin}/maintenance/records/new?vehicle=${victoris.id}`,
    );

    await user.click(card.getByRole("button", { name: "Copy log toll link" }));
    expect(await navigator.clipboard.readText()).toBe(
      `${location.origin}/expenses/new?category=toll&vehicle=${victoris.id}`,
    );
    expect(await screen.findByText("Link copied.")).toBeInTheDocument();
    expect(card.getByText("Set up Siri Shortcuts")).toBeInTheDocument();
  });

  it("asks for a vehicle first when the garage is empty", async () => {
    api({ ...base, "GET /vehicles": () => okPage([]) });
    renderApp("/settings/vehicles");
    const card = await quickAddCard();

    expect(await card.findByText("Add a vehicle first")).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Add vehicle" })).toHaveAttribute("href", "/garage/new");
    expect(card.queryByText("Set up Siri Shortcuts")).not.toBeInTheDocument();
  });
});
