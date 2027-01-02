import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { fail, mockApi, ok, okPage, testSession, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

beforeEach(() => {
  useSessionStore.getState().clearSession();
  sessionStorage.clear();
});

const PASSWORD = "Drive2026safe";

async function fillRegistration(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Full name"), "Arjun Mehta");
  await user.type(screen.getByLabelText("Email address"), "arjun.mehta@example.in");
  await user.type(screen.getByLabelText("Password"), "Monsoon-highway-2026");
  await user.type(screen.getByLabelText("Confirm password"), "Monsoon-highway-2026");
  await user.click(screen.getByRole("checkbox", { name: /I agree to the Terms/ }));
}

/** What the register screen leaves behind for the code screen. */
const pending = (sentAt = Date.now()) =>
  sessionStorage.setItem(
    "automate.pending-verification",
    JSON.stringify({ email: "arjun.mehta@example.in", sentAt }),
  );

describe("theme on the signed-out pages", () => {
  it("changes on this device without calling the API", async () => {
    const calls = mockApi(fail(401, "UNAUTHORIZED", "Authentication required"));
    renderApp("/login");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change theme" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Light" }));

    await waitFor(() => expect(document.documentElement).toHaveClass("light"));
    expect(calls).toHaveLength(0);
  });
});

describe("sign in", () => {
  it("signs in and returns to the page the user asked for", async () => {
    const calls = mockApi(ok(testSession()));
    const router = renderApp("/trips"); // RequireAuth → /login, remembering /trips
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Email address"), "  Arjun.Mehta@Example.in ");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.click(screen.getByRole("checkbox", { name: "Keep me signed in on this device" }));
    await user.click(screen.getByRole("button", { name: "Sign in to AutoMate" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Trips" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/trips");
    // The shared schema normalises the email before it is sent.
    expect(JSON.parse(calls[0]?.data as string)).toEqual({
      email: "arjun.mehta@example.in",
      password: PASSWORD,
      rememberMe: false,
    });
  });

  it("returns to a quick-add link with its vehicle and category", async () => {
    const creta = testVehicle({ id: "0190d4a2-0000-7000-8000-00000000a002", model: "Creta" });
    const sub = { parentId: "c1", custom: false, active: true, usage: 0, subcategories: [] };
    const daily = {
      ...sub,
      id: "c1",
      key: "DAILY_USAGE",
      name: "Daily usage",
      icon: "route",
      costClass: "OPERATING",
      parentId: null,
      subcategories: [
        { ...sub, id: "c2", key: "DAILY_USAGE.PARKING", name: "Parking", icon: "route" },
      ],
    };
    mockApi((config) => {
      const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
      if (key === "POST /auth/login") return ok(testSession());
      if (key === "GET /vehicles") return okPage([testVehicle(), creta]);
      if (key === "GET /expense-categories") return okPage([daily]);
      if (key === "GET /expenses") return okPage([]);
      return fail(404, "NOT_FOUND", "Not found");
    });
    const link = `/expenses/new?category=parking&vehicle=${creta.id}`;
    const router = renderApp(link);
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Email address"), "arjun.mehta@example.in");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in to AutoMate" }));

    expect(await screen.findByRole("combobox", { name: /Subcategory/ })).toHaveTextContent(
      "Parking",
    );
    const { pathname, search } = router.state.location;
    expect(`${pathname}${search}`).toBe(link);
    expect(screen.queryByText(/in this link isn't available/)).not.toBeInTheDocument();
  });

  it("shows the API's message for wrong credentials and stays on the page", async () => {
    mockApi(fail(401, "UNAUTHORIZED", "Incorrect email or password."));
    const router = renderApp("/login");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Email address"), "arjun.mehta@example.in");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in to AutoMate" }));

    expect(await screen.findByText("Incorrect email or password.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(useSessionStore.getState().status).toBe("anonymous");
  });

  it("toggles password visibility", async () => {
    renderApp("/login");
    const user = userEvent.setup();
    const password = await screen.findByLabelText("Password");

    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
  });
});

describe("registration", () => {
  it("validates every field before calling the API", async () => {
    const calls = mockApi(ok(testSession(), 201));
    renderApp("/register");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create AutoMate account" }));

    expect(await screen.findByText("Enter your full name")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByText("Use at least 10 characters")).toBeInTheDocument();
    expect(
      screen.getByText("Accept the Terms of Service and Privacy Policy to continue"),
    ).toBeInTheDocument();
    for (const [name, href] of [
      ["Terms of Service", "/terms"],
      ["Privacy Policy", "/privacy"],
    ] as const)
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    expect(calls).toHaveLength(0);
  });

  it("asks for the password twice", async () => {
    const calls = mockApi(ok({ email: "arjun.mehta@example.in", sent: true }, 202));
    renderApp("/register");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Password"), PASSWORD);
    await user.type(screen.getByLabelText("Confirm password"), "Drive2026saf");
    await user.click(screen.getByRole("button", { name: "Create AutoMate account" }));

    expect(await screen.findByText("The passwords don't match")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("shows a breached password on the password field", async () => {
    const message = "This password has appeared in a data breach. Choose a different one.";
    mockApi(fail(400, "BAD_REQUEST", message, [{ field: "password", message }]));
    renderApp("/register");
    const user = userEvent.setup();

    await fillRegistration(user);
    await user.click(screen.getByRole("button", { name: "Create AutoMate account" }));

    expect(await screen.findAllByText(message)).not.toHaveLength(0);
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
  });

  it("says so when the code couldn't be sent, and still opens the code screen", async () => {
    mockApi(ok({ email: "arjun.mehta@example.in", sent: false }, 202));
    renderApp("/register");
    const user = userEvent.setup();

    await fillRegistration(user);
    await user.click(screen.getByRole("button", { name: "Create AutoMate account" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Check your email" }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/we couldn't send the code just now/)).toBeInTheDocument();
  });

  it("creates the account, asks for the emailed code, then signs in", async () => {
    const calls = mockApi((config) =>
      config.url === "/auth/register"
        ? ok({ email: "arjun.mehta@example.in", sent: true }, 202)
        : config.url === "/auth/verify-email"
          ? ok(testSession())
          : config.url === "/vehicles"
            ? okPage([])
            : fail(404, "NOT_FOUND", "Not found"),
    );
    const router = renderApp("/register");
    const user = userEvent.setup();

    await fillRegistration(user);
    expect(screen.getByText("Strong")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create AutoMate account" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Check your email" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/We sent a 6-digit code to arjun.mehta@example.in/),
    ).toBeInTheDocument();
    expect(JSON.parse(calls[0]?.data as string)).not.toHaveProperty("confirmPassword");

    await user.type(screen.getByLabelText("Verification code"), "482 913");
    await user.click(screen.getByRole("button", { name: "Verify email" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/dashboard");
    expect(await screen.findByText("Welcome to AutoMate, Arjun.")).toBeInTheDocument();
    expect(
      JSON.parse(calls.find((call) => call.url === "/auth/verify-email")?.data as string),
    ).toEqual({
      email: "arjun.mehta@example.in",
      otp: "482913",
    });
  });
});

describe("sign in, unverified", () => {
  it("goes to the code screen when the email isn't verified yet", async () => {
    mockApi(
      fail(
        403,
        "EMAIL_NOT_VERIFIED",
        "Verify your email to log in. We've sent a code to arjun.mehta@example.in.",
      ),
    );
    const router = renderApp("/login");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Email address"), "arjun.mehta@example.in");
    await user.type(screen.getByLabelText("Password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in to AutoMate" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Check your email" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/verify-email");
    // The API's own words say whether a code actually went out.
    expect(
      await screen.findByText(
        "Verify your email to log in. We've sent a code to arjun.mehta@example.in.",
      ),
    ).toBeInTheDocument();
  });
});

describe("email verification", () => {
  it("puts a wrong code's message, with the tries left, on the code field", async () => {
    pending();
    mockApi(fail(400, "CODE_INVALID", "That code isn't right. 4 tries left."));
    renderApp("/verify-email");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Verification code"), "000000");
    await user.click(screen.getByRole("button", { name: "Verify email" }));

    expect(await screen.findByText("That code isn't right. 4 tries left.")).toBeInTheDocument();
    expect(screen.getByLabelText("Verification code")).toHaveAttribute("aria-invalid", "true");
  });

  it("waits out the cooldown, then resends", async () => {
    pending(Date.now() - 61_000);
    const calls = mockApi(ok({ email: "arjun.mehta@example.in", sent: true }, 202));
    renderApp("/verify-email");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Resend code" }));

    expect(
      await screen.findByText("We've sent a new code to arjun.mehta@example.in."),
    ).toBeInTheDocument();
    expect(calls[0]?.url).toBe("/auth/resend-verification");
    expect(
      screen.getByRole("button", { name: /Resend code in 1:00|Resend code in 0:59/ }),
    ).toBeDisabled();
  });

  it("asks for the email when this tab doesn't remember it", async () => {
    renderApp("/verify-email");
    expect(await screen.findByLabelText("Email address")).toBeInTheDocument();
    expect(screen.getByText(/Enter the email you signed up with/)).toBeInTheDocument();
  });
});

describe("password reset", () => {
  it("answers with the same sent state whatever the address", async () => {
    const calls = mockApi(ok(null, 204));
    renderApp("/forgot-password");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Email address"), "arjun.mehta@example.in");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(
      await screen.findByText(/If an account exists for arjun.mehta@example.in/),
    ).toBeInTheDocument();
    expect(calls[0]?.url).toBe("/auth/forgot-password");
  });

  it("sets a new password from the link and drops the token from the address", async () => {
    const calls = mockApi(ok(null, 204));
    const router = renderApp("/reset-password#token=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("New password"), "Monsoon-highway-2026");
    await user.type(screen.getByLabelText("Confirm password"), "Monsoon-highway-2026");
    await user.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByText("Password updated")).toBeInTheDocument();
    expect(router.state.location.hash).toBe("");
    expect(JSON.parse(calls[0]?.data as string)).toEqual({
      token: "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG",
      password: "Monsoon-highway-2026",
    });
  });

  it("explains an expired link and offers a new one", async () => {
    mockApi(fail(400, "LINK_EXPIRED", "This link has expired. Ask for a new one."));
    renderApp("/reset-password#token=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("New password"), "Monsoon-highway-2026");
    await user.type(screen.getByLabelText("Confirm password"), "Monsoon-highway-2026");
    await user.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByText("This link has expired")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Send a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("says a link without a token isn't valid", async () => {
    renderApp("/reset-password");
    expect(await screen.findByText("This link isn't valid")).toBeInTheDocument();
  });
});

describe("email unsubscribe", () => {
  const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";

  it("unsubscribes only when the button is pressed, and drops the token", async () => {
    const calls = mockApi(ok(null, 204));
    const router = renderApp(`/unsubscribe#token=${TOKEN}`);
    const user = userEvent.setup();

    expect(await screen.findByText("Stop daily reminder emails?")).toBeInTheDocument();
    expect(router.state.location.hash).toBe("");
    expect(calls).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Unsubscribe" }));

    expect(await screen.findByText("You're unsubscribed")).toBeInTheDocument();
    expect(calls[0]?.url).toBe("/email/unsubscribe");
    expect(JSON.parse(calls[0]?.data as string)).toEqual({ token: TOKEN });
  });

  it("says a wrong link isn't valid", async () => {
    mockApi(fail(404, "NOT_FOUND", "This unsubscribe link isn't valid."));
    renderApp(`/unsubscribe#token=${TOKEN}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Unsubscribe" }));
    expect(await screen.findByText("This link isn't valid")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings/notifications",
    );
  });

  it("offers a retry when the server fails", async () => {
    let calls = 0;
    mockApi(() => (++calls === 1 ? fail(500, "INTERNAL_ERROR", "Boom") : ok(null, 204)));
    renderApp(`/unsubscribe#token=${TOKEN}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Unsubscribe" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("You're unsubscribed")).toBeInTheDocument();
  });

  it("says a link without a token isn't valid, without calling the server", async () => {
    const calls = mockApi(ok(null, 204));
    renderApp("/unsubscribe");
    expect(await screen.findByText("This link isn't valid")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
});
