import type {
  MaintenanceSchedule,
  RecurringPayment,
  Reminder,
  TripPlan,
  VehicleDocument,
} from "@automate/shared";
import { describe, expect, it } from "vitest";

import { INDIA_TEXT } from "@/common/format";

import { calendarEvents, type CalendarSources } from "./calendar-events";
import { toIcs } from "./ics";

const CAR = "0190d4a2-0000-7000-8000-0000000000c1";
const ARCHIVED = "0190d4a2-0000-7000-8000-0000000000c2";
const NOW = new Date("2026-12-03T08:00:00.000Z");
const UPDATED = "2026-11-20T10:00:00.000Z";

const context = {
  vehicles: new Map([[CAR, "Hyundai Creta"]]),
  link: (path: string) => `https://app.example.in${path}`,
  now: NOW,
  text: INDIA_TEXT,
};
const none: CalendarSources = {
  documents: [],
  schedules: [],
  payments: [],
  reminders: [],
  trips: [],
};

const doc = (overrides: Partial<VehicleDocument> = {}) =>
  ({
    id: "d1",
    vehicleId: CAR,
    type: "INSURANCE",
    name: "Insurance",
    number: "POL-123456",
    notes: "Agent: 98100 00000",
    expiryDate: "2027-01-15",
    updatedAt: UPDATED,
    ...overrides,
  }) as VehicleDocument;

const schedule = (overrides: Partial<MaintenanceSchedule> = {}) =>
  ({
    id: "s1",
    vehicleId: CAR,
    name: "Engine oil change",
    pausedAt: null,
    updatedAt: UPDATED,
    due: {
      status: "UPCOMING",
      decidedBy: "DATE",
      date: {
        nextDue: "2027-02-01",
        daysRemaining: 60,
        status: "UPCOMING",
        from: null,
        basis: "LAST_DONE",
      },
      distance: {
        nextDueKm: 45000,
        kmRemaining: 3000,
        status: "UPCOMING",
        fromKm: null,
        basis: "LAST_DONE",
      },
    },
    ...overrides,
  }) as unknown as MaintenanceSchedule;

const payment = (overrides: Partial<RecurringPayment> = {}) =>
  ({
    recurringId: "r1",
    vehicleId: CAR,
    title: "Car loan EMI",
    dueDate: "2026-12-05",
    date: "2026-12-05",
    amount: "15600.00",
    state: "DUE",
    loan: { loanId: "l1", number: 13, of: 60, principal: "12000.00", interest: "3600.00" },
    ...overrides,
  }) as RecurringPayment;

const reminder = (overrides: Partial<Reminder> = {}) =>
  ({
    id: "m1",
    vehicleId: null,
    title: "Check tyre pressure",
    dueDate: "2026-12-10",
    notes: "Use the garage gauge",
    doneAt: null,
    updatedAt: UPDATED,
    ...overrides,
  }) as Reminder;

const trip = (overrides: Partial<TripPlan> = {}) =>
  ({
    id: "t1",
    vehicleId: CAR,
    status: "PLANNED",
    title: null,
    origin: "Gurugram",
    destination: "Jaipur",
    category: { id: "c1", key: "ROAD_TRIP", name: "Road trip" },
    date: "2026-12-20",
    endDate: "2026-12-22",
    notes: "Hotel booked",
    updatedAt: UPDATED,
    ...overrides,
  }) as unknown as TripPlan;

describe("calendarEvents", () => {
  it("maps every source to an all-day event with a link back into the app", () => {
    const events = calendarEvents(
      {
        documents: [doc()],
        schedules: [schedule()],
        payments: [
          payment(),
          payment({ recurringId: "r2", title: "Parking pass", amount: "1500.00", loan: null }),
        ],
        reminders: [reminder()],
        trips: [trip()],
      },
      context,
    );
    expect(
      events.map(({ summary, start, end, url, description }) => ({
        summary,
        start,
        end,
        url,
        description,
      })),
    ).toEqual([
      {
        summary: "Insurance expires · Hyundai Creta",
        start: "2027-01-15",
        end: undefined,
        url: "https://app.example.in/documents/d1",
        description: undefined,
      },
      {
        summary: "Engine oil change due · Hyundai Creta",
        start: "2027-02-01",
        end: undefined,
        url: "https://app.example.in/maintenance/schedules/s1",
        description: "Due on 1 Feb 2027 or at 45,000 km, whichever comes first.",
      },
      {
        summary: "EMI ₹15,600.00 · Hyundai Creta",
        start: "2026-12-05",
        end: undefined,
        url: "https://app.example.in/expenses/recurring?pay=r1&due=2026-12-05",
        description: "EMI 13 of 60.",
      },
      {
        summary: "Parking pass ₹1,500.00 · Hyundai Creta",
        start: "2026-12-05",
        end: undefined,
        url: "https://app.example.in/expenses/recurring?pay=r2&due=2026-12-05",
        description: undefined,
      },
      {
        summary: "Reminder: Check tyre pressure",
        start: "2026-12-10",
        end: undefined,
        url: "https://app.example.in/notifications/reminders?reminder=m1",
        description: undefined,
      },
      {
        summary: "Trip: Gurugram → Jaipur · Hyundai Creta",
        start: "2026-12-20",
        end: "2026-12-22",
        url: "https://app.example.in/trips/planner/t1",
        description: undefined,
      },
    ]);
  });

  it("never puts notes, document numbers or ids in the text", () => {
    const ics = toIcs(
      calendarEvents(
        {
          documents: [doc()],
          schedules: [],
          payments: [],
          reminders: [reminder()],
          trips: [trip()],
        },
        context,
      ),
      "AutoMate",
    );
    for (const secret of [
      "POL-123456",
      "98100",
      "garage gauge",
      "Hotel booked",
      CAR,
      "d1@",
      "m1@",
    ]) {
      expect(ics).not.toContain(secret);
    }
  });

  it("keeps UIDs stable and distinct per payment due date", () => {
    const first = calendarEvents({ ...none, payments: [payment()], documents: [doc()] }, context);
    const again = calendarEvents(
      {
        ...none,
        payments: [payment({ date: "2026-12-08" })],
        documents: [doc({ expiryDate: "2027-02-01" })],
      },
      context,
    );
    expect(again.map((event) => event.uid)).toEqual(first.map((event) => event.uid));
    const next = calendarEvents(
      { ...none, payments: [payment({ dueDate: "2027-01-05" })] },
      context,
    );
    expect(next[0]!.uid).not.toBe(first[0]!.uid);
    expect(first[0]!.uid).toMatch(/^[0-9a-f]{32}@automate$/);
  });

  it("uses the postponed date for a payment", () => {
    const [event] = calendarEvents(
      { ...none, payments: [payment({ date: "2026-12-08" })] },
      context,
    );
    expect(event!.start).toBe("2026-12-08");
  });

  it("leaves out what has no reliable date or isn't open", () => {
    const events = calendarEvents(
      {
        documents: [doc({ expiryDate: null })],
        schedules: [
          schedule({ pausedAt: "2026-11-01T00:00:00.000Z" }),
          schedule({
            id: "s2",
            due: { status: "COMPLETED", decidedBy: null, date: null, distance: null },
          } as never),
          schedule({
            id: "s3",
            due: { status: "UPCOMING", decidedBy: "DISTANCE", date: null, distance: null },
          } as never),
        ],
        payments: [],
        reminders: [reminder({ doneAt: "2026-12-01T00:00:00.000Z" })],
        trips: [
          trip({ status: "DRAFT" }),
          trip({ id: "t2", status: "CANCELLED" }),
          trip({ id: "t3", status: "COMPLETED" }),
        ],
      },
      context,
    );
    expect(events).toEqual([]);
  });

  it("leaves out archived vehicles' items and keeps items without a vehicle", () => {
    const events = calendarEvents(
      {
        ...none,
        documents: [
          doc({ vehicleId: ARCHIVED }),
          doc({ id: "d2", name: "Driving licence", vehicleId: null }),
        ],
        payments: [payment({ vehicleId: ARCHIVED })],
      },
      context,
    );
    expect(events.map((event) => event.summary)).toEqual(["Driving licence expires"]);
  });

  it("names a trip by its title, else its route, else its category", () => {
    const names = calendarEvents(
      {
        ...none,
        trips: [trip({ title: "Diwali drive" }), trip({ id: "t2", origin: null })],
      },
      context,
    ).map((event) => event.summary);
    expect(names).toEqual([
      "Trip: Diwali drive · Hyundai Creta",
      "Trip: Road trip · Hyundai Creta",
    ]);
  });
});
