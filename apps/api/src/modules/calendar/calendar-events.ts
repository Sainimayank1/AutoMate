import { createHash } from "node:crypto";

import type {
  MaintenanceSchedule,
  RecurringPayment,
  Reminder,
  TripPlan,
  VehicleDocument,
} from "@automate/shared";
import { ScheduleStatus } from "@automate/shared";

import type { TextFormat } from "@/common/format";

import type { CalendarEvent } from "./ics";

/** What the feed shows, each read from the module that owns it (no rules repeated here). */
export interface CalendarSources {
  documents: VehicleDocument[];
  schedules: MaintenanceSchedule[];
  payments: RecurringPayment[];
  reminders: Reminder[];
  trips: TripPlan[];
}

export interface CalendarContext {
  /** The user's active vehicles by id ("Hyundai Creta"): never the registration number. */
  vehicles: Map<string, string>;
  /** An app path as a full web link. */
  link: (path: string) => string;
  /** DTSTAMP for sources without an updatedAt (payments are worked out, not stored). */
  now: Date;
  /** The account's dates, units and currency for event text. */
  text: TextFormat;
}

/** Stable and opaque: the same item keeps its UID across refreshes, and no id is shown. */
const uid = (key: string) =>
  `${createHash("sha256").update(key).digest("hex").slice(0, 32)}@automate`;

/**
 * The feed's events. Items of archived or unknown vehicles are left out; items without a vehicle
 * (a driving licence, a general reminder) stay. Text is the item's own name plus the vehicle's
 * make and model; notes, numbers and ids never go in.
 */
export function calendarEvents(
  sources: CalendarSources,
  context: CalendarContext,
): CalendarEvent[] {
  const { vehicles, link, now, text } = context;
  const shown = (vehicleId: string | null) => vehicleId === null || vehicles.has(vehicleId);
  const suffix = (vehicleId: string | null) => {
    const name = vehicleId ? vehicles.get(vehicleId) : undefined;
    return name ? ` · ${name}` : "";
  };
  const events: CalendarEvent[] = [];

  for (const document of sources.documents) {
    if (!document.expiryDate || !shown(document.vehicleId)) continue;
    events.push({
      uid: uid(`document:${document.id}`),
      summary: `${document.name} expires${suffix(document.vehicleId)}`,
      start: document.expiryDate,
      url: link(`/documents/${document.id}`),
      stamp: new Date(document.updatedAt),
    });
  }

  for (const schedule of sources.schedules) {
    const date = schedule.due.date;
    if (!date || schedule.pausedAt || schedule.due.status === ScheduleStatus.COMPLETED) continue;
    if (!shown(schedule.vehicleId)) continue;
    const distance = schedule.due.distance;
    events.push({
      uid: uid(`maintenance:${schedule.id}`),
      summary: `${schedule.name} due${suffix(schedule.vehicleId)}`,
      description: distance
        ? `Due on ${text.day(date.nextDue)} or at ${text.distance(distance.nextDueKm)}, whichever comes first.`
        : undefined,
      start: date.nextDue,
      url: link(`/maintenance/schedules/${schedule.id}`),
      stamp: new Date(schedule.updatedAt),
    });
  }

  for (const payment of sources.payments) {
    if (!shown(payment.vehicleId)) continue;
    const amount = text.money(payment.amount);
    const what = payment.loan ? "EMI" : payment.title;
    events.push({
      // A payment is its schedule plus its due date; postponing moves it, so `date` is the day.
      uid: uid(`payment:${payment.recurringId}:${payment.dueDate}`),
      summary: `${what} ${amount}${suffix(payment.vehicleId)}`,
      description: payment.loan ? `EMI ${payment.loan.number} of ${payment.loan.of}.` : undefined,
      start: payment.date,
      url: link(
        `/expenses/recurring?${new URLSearchParams({ pay: payment.recurringId, due: payment.dueDate }).toString()}`,
      ),
      stamp: now,
    });
  }

  for (const reminder of sources.reminders) {
    if (reminder.doneAt || !shown(reminder.vehicleId)) continue;
    events.push({
      uid: uid(`reminder:${reminder.id}`),
      summary: `Reminder: ${reminder.title}${suffix(reminder.vehicleId)}`,
      start: reminder.dueDate,
      url: link(`/notifications/reminders?reminder=${reminder.id}`),
      stamp: new Date(reminder.updatedAt),
    });
  }

  for (const trip of sources.trips) {
    if (trip.status !== "PLANNED" || !shown(trip.vehicleId)) continue;
    const route = trip.origin && trip.destination ? `${trip.origin} → ${trip.destination}` : null;
    events.push({
      uid: uid(`trip:${trip.id}`),
      summary: `Trip: ${trip.title ?? route ?? trip.category.name}${suffix(trip.vehicleId)}`,
      start: trip.date,
      end: trip.endDate ?? undefined,
      url: link(`/trips/planner/${trip.id}`),
      stamp: new Date(trip.updatedAt),
    });
  }

  return events;
}
