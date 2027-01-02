import { createReminderSchema, updateReminderSchema } from "@automate/shared";
import { z } from "zod";

import { RemindersController } from "@/modules/notifications/reminders.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
} from "../server/mcp-tool";

const reminderId = recordId("reminder");

const getReminder = (args: { id: string }, call: CallRoute) =>
  call(RemindersController, "get", { params: { id: args.id } }, (service, _owner, user) =>
    service.get(user, args.id),
  );

export const reminderTools = [
  defineTool({
    name: "get_reminder",
    title: "One reminder",
    description: "One of the person's own reminders in full.",
    scope: "automate.analytics.read",
    kind: "read",
    input: z.object({ id: reminderId }),
    run: getReminder,
  }),
  defineTool({
    name: "create_reminder",
    title: "Add a reminder",
    description:
      "Add a reminder for the person, for a vehicle or none, once or repeating. Services due come from schedules and expiry from documents: don't add reminders for those. Set reminder.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: "automate.reminders.write",
    kind: "create",
    input: z.object({ reminder: createReminderSchema.strict() }),
    run: ({ reminder }, call) =>
      call(RemindersController, "create", { body: reminder }, (service, _owner, user) =>
        service.create(user, reminder),
      ),
  }),
  defineTool({
    name: "update_reminder",
    title: "Change a reminder",
    description: "Change a reminder. Send only the fields that change; null clears one.",
    scope: "automate.reminders.write",
    kind: "update",
    input: z.object({ id: reminderId, changes: updateReminderSchema.strict(), expectedUpdatedAt }),
    run: ({ id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        RemindersController,
        "update",
        { params: { id }, body: changes },
        (service, _owner, user) => service.update(user, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_reminder",
    title: "Delete a reminder",
    description:
      "Delete a reminder for good, after the person confirms. When it's done, use set_reminder_done.",
    scope: "automate.reminders.write",
    kind: "delete",
    input: z.object({ id: reminderId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getReminder(args, call);
      return `Delete the reminder "${item.title}" due ${item.dueDate}?`;
    },
    run: ({ id, expectedUpdatedAt: seen }, call) =>
      call(RemindersController, "remove", { params: { id } }, (service, _owner, user) =>
        service.remove(user, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "set_reminder_done",
    title: "Mark a reminder done",
    description:
      "Mark a reminder done, or open it again. A repeating one moves to its next date: send the dueDate it was done for, so a retry doesn't move it twice.",
    scope: "automate.reminders.write",
    kind: "update",
    input: z.object({ id: reminderId, done: z.boolean(), dueDate: z.iso.date().optional() }),
    run: ({ id, done, dueDate }, call) =>
      done
        ? call(
            RemindersController,
            "done",
            { params: { id }, body: { dueDate } },
            (service, _owner, user) => service.done(user, id, { dueDate }),
          )
        : call(RemindersController, "reopen", { params: { id } }, (service, _owner, user) =>
            service.reopen(user, id),
          ),
  }),
];
