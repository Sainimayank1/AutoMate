import "@testing-library/jest-dom/vitest";
// jsdom has no IndexedDB; offline support keeps its account registry there.
import "fake-indexeddb/auto";

import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { fail, mockApi } from "@/test/mock-api";

// Routes are lazy chunks transformed on first import; in the parallel full run, a file's first
// render (the dashboard pulls in the charts) can take over 3 s to appear. Waiting longer only
// matters when it's slow.
configure({ asyncUtilTimeout: 6000 });

// No test talks to a real server: unmocked requests get a 404 (never a 401, which would sign out).
beforeEach(() => {
  mockApi(fail(404, "NOT_FOUND", "Not mocked in this test"));
});

// The app's QueryClient is a singleton: drop cached API data so tests can't leak into each other.
afterEach(() => {
  cleanup();
  queryClient.clear();
});

// jsdom has no matchMedia; the sidebar and theme provider need it. Reports desktop, light mode.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: vi.fn((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// jsdom has no ResizeObserver; Radix (checkbox, popover) measures elements with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom gaps used by Radix Select and by page scrolling.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};
// The dashboard's edit mode slides sections with the Web Animations API.
Element.prototype.animate ??= vi.fn() as unknown as Element["animate"];
window.scrollTo = vi.fn() as typeof window.scrollTo;
