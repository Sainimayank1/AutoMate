import type {
  Vehicle,
  VehicleActivity,
  VehicleInvitation,
  VehicleMember,
  VehicleRole,
} from "@automate/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, type MockReply, ok, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

const as = (role: VehicleRole, memberCount = 1): Vehicle =>
  testVehicle({
    access: { role, ownerName: role === "OWNER" ? null : "Priya Nair", memberCount },
  });
const id = testVehicle().id;
const SANA = "0190d4a2-0000-7000-8000-000000000002";
const member = (overrides: Partial<VehicleMember>): VehicleMember => ({
  userId: testUser.id,
  name: testUser.name,
  email: testUser.email,
  avatarUrl: null,
  role: "OWNER",
  joinedAt: "2026-11-01T05:00:00.000Z",
  you: true,
  ...overrides,
});
const sana = member({
  userId: SANA,
  name: "Sana Iyer",
  email: "sana.iyer@example.in",
  role: "DRIVER",
  you: false,
});
const invitation = (overrides: Partial<VehicleInvitation> = {}): VehicleInvitation => ({
  id: "0190d4a2-0000-7000-8000-00000000e001",
  vehicleId: id,
  vehicleName: "Maruti Suzuki Victoris LXI",
  registrationNumber: "HR26EV4821",
  email: "kabir.shah@example.in",
  role: "DRIVER",
  invitedBy: "Priya Nair",
  status: "PENDING",
  createdAt: "2026-12-20T06:00:00.000Z",
  expiresAt: "2026-12-27T06:00:00.000Z",
  link: null,
  ...overrides,
});

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
function api(vehicle: Vehicle, routes: Routes = {}) {
  const all: Routes = {
    "GET /vehicles": () => okPage([vehicle]),
    [`GET /vehicles/${id}`]: () => ok(vehicle),
    [`GET /vehicles/${id}/members`]: () => okPage([member({}), sana]),
    [`GET /vehicles/${id}/invitations`]: () => okPage([]),
    "GET /vehicle-transfers": () => okPage([]),
    ...routes,
  };
  return mockApi((config) => {
    const archived = (config.params as { archived?: boolean } | undefined)?.archived;
    if (archived) return okPage([]);
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return all[key]?.(config) ?? fail(404, "NOT_FOUND", "Not found");
  });
}
const bodyOf = (config: InternalAxiosRequestConfig | undefined) =>
  JSON.parse(String(config?.data)) as Record<string, unknown>;

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
  useActiveVehicleStore.setState({ activeVehicleId: null });
});

describe("vehicle members", () => {
  it("invites someone by email with a role and shows the link once", async () => {
    const calls = api(as("OWNER"), {
      [`POST /vehicles/${id}/invitations`]: () =>
        ok(invitation({ link: "https://app.test/invitation#token=abc" }), 201),
    });
    renderApp(`/garage/${id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Members" }));
    await user.click(await screen.findByRole("button", { name: "Invite" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Their account email"), "kabir.shah@example.in");
    await user.click(dialog.getByRole("button", { name: "Send invitation" }));
    expect(await screen.findByLabelText("Invitation link")).toHaveValue(
      "https://app.test/invitation#token=abc",
    );
    expect(bodyOf(calls.find((call) => call.method === "post"))).toEqual({
      email: "kabir.shah@example.in",
      role: "DRIVER",
    });
  });

  it("removes a member only after confirming", async () => {
    const calls = api(as("OWNER"), {
      [`DELETE /vehicles/${id}/members/${SANA}`]: () => ({ status: 204 }),
    });
    renderApp(`/garage/${id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Members" }));
    await user.click(await screen.findByRole("button", { name: "Remove Sana Iyer" }));
    expect(calls.some((call) => call.method === "delete")).toBe(false);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }),
    );
    await waitFor(() => expect(calls.some((call) => call.method === "delete")).toBe(true));
  });

  it("shows a driver the members, their own way out, and no controls for the rest", async () => {
    const calls = api(as("DRIVER", 2), {
      [`GET /vehicles/${id}/members`]: () =>
        okPage([
          member({ userId: "u-owner", name: "Priya Nair", email: "priya@example.in", you: false }),
          member({ role: "DRIVER" }),
          sana,
        ]),
    });
    renderApp(`/garage/${id}`);
    const user = userEvent.setup();
    expect((await screen.findAllByText("Priya Nair's · Driver")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Transfer vehicle" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit vehicle" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Members" }));
    expect(await screen.findByRole("button", { name: "Leave" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invite" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
    expect(calls.some((call) => call.url?.endsWith("/invitations"))).toBe(false);
  });

  it("lists who did what", async () => {
    const entry: VehicleActivity = {
      id: "a1",
      actor: { userId: SANA, name: "Sana Iyer", avatarUrl: null },
      action: "created",
      area: "fuel",
      recordId: "f1",
      subject: "HP Petrol Pump",
      amount: "2450.00",
      role: null,
      createdAt: "2026-12-22T13:10:00.000Z",
    } as VehicleActivity;
    api(as("OWNER"), { [`GET /vehicles/${id}/activity`]: () => okPage([entry]) });
    renderApp(`/garage/${id}`);
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Activity" }));
    expect(await screen.findByText("Sana Iyer added a fill-up")).toBeInTheDocument();
    expect(screen.getByText("HP Petrol Pump · ₹2,450.00")).toBeInTheDocument();
  });
});

describe("vehicle invitations", () => {
  it("accepts an invitation from its link, keeping the secret out of every URL", async () => {
    const calls = api(as("DRIVER"), {
      "POST /vehicle-invitations/lookup": () => ok(invitation()),
      [`POST /vehicle-invitations/${invitation().id}/accept`]: () =>
        ok(invitation({ status: "ACCEPTED" })),
    });
    const router = renderApp("/invitation#token=s3cret");
    const card = within(
      await screen.findByRole("region", { name: /Priya Nair invited you to Maruti Suzuki/ }),
    );
    expect(router.state.location.hash).toBe("");
    expect(calls.some((call) => JSON.stringify([call.url, call.params]).includes("s3cret"))).toBe(
      false,
    );
    // Opening it accepts nothing.
    expect(calls.some((call) => call.url?.endsWith("/accept"))).toBe(false);
    await userEvent.setup().click(card.getByRole("button", { name: "Accept invitation" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/garage/${id}`));
  });

  it("says why a link can't be used", async () => {
    api(as("OWNER"), {
      "POST /vehicle-invitations/lookup": () => ok(invitation({ status: "EXPIRED" })),
    });
    renderApp("/invitation#token=old");
    expect(
      await screen.findByText("This invitation has expired. Ask for a new one."),
    ).toBeInTheDocument();
  });
});

describe("what a role may do", () => {
  const openQuickAdd = async (role: VehicleRole) => {
    api(as(role));
    renderApp("/garage");
    await screen.findByRole("article");
    await userEvent.setup().click(screen.getAllByRole("button", { name: "Add" })[0]!);
    return (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
  };
  it("lets a viewer add only their own reminders", async () => {
    expect(await openQuickAdd("VIEWER")).toEqual(["Reminder"]);
  });
  it("lets a driver add records, not documents", async () => {
    expect(await openQuickAdd("DRIVER")).toEqual([
      "Fuel entry",
      "Expense",
      "Service record",
      "Trip",
      "Reminder",
    ]);
  });
  it("keeps budgets and loans from drivers", async () => {
    api(as("DRIVER"));
    renderApp("/expenses/budgets");
    expect(await screen.findByText("Not part of your role")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Budgets" })).not.toBeInTheDocument();
  });
});
