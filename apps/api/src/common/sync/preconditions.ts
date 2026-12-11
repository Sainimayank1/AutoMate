import { ErrorCode } from "@automate/shared";
import {
  applyDecorators,
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
  PreconditionFailedException,
} from "@nestjs/common";
import { ApiHeader } from "@nestjs/swagger";
import type { Request } from "express";

import { ApiErrorResponses } from "@/common/decorators/api-response.decorators";

/**
 * Optimistic concurrency for offline-capable edits and deletes (docs/architecture/api-conventions.md
 * §8): `If-Match` carries the record's `updatedAt` as the client last saw it. Without the header
 * nothing is checked, so online forms work as before.
 */

const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
export const RECORD_CHANGED_MESSAGE = "This was changed somewhere else since you opened it.";

/** `"2026-12-10T09:30:00.123Z"` → that time; no header → undefined; anything else → 400. */
export function parseIfMatch(header: string | undefined): Date | undefined {
  if (header === undefined) return undefined;
  const value = /^"([^"]*)"$/.exec(header.trim())?.[1];
  if (!value || !ISO_MS.test(value)) {
    throw new BadRequestException(
      'If-Match must be the record\'s updatedAt in quotes, e.g. "2026-12-10T09:30:00.123Z"',
    );
  }
  return new Date(value);
}

/** The version the client last saw, from `If-Match`. */
export const IfMatch = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  parseIfMatch(context.switchToHttp().getRequest<Request>().header("if-match")),
);

/** Swagger for a route that takes `If-Match`. */
export const Preconditioned = () =>
  applyDecorators(
    ApiHeader({
      name: "If-Match",
      required: false,
      description:
        "The record's `updatedAt` as last seen, in quotes. Changed since: 412 `RECORD_CHANGED`. Without it, nothing is checked.",
    }),
    ApiErrorResponses(412),
  );

/**
 * 412 when the client named a version and the record has moved on. Call it inside the write's
 * transaction, after the locked read. A missing record is left to the caller's 404.
 */
export function assertUnchanged(
  row: { updatedAt: Date } | null | undefined,
  expected: Date | undefined,
) {
  if (expected && row && row.updatedAt.getTime() !== expected.getTime()) {
    throw new PreconditionFailedException({
      code: ErrorCode.RECORD_CHANGED,
      message: RECORD_CHANGED_MESSAGE,
    });
  }
}

/**
 * For a service that reads the record, checks it, then writes without a row lock: filter the
 * write itself (`updateMany`/`deleteMany`) on the version the client saw, so a change landing in
 * between still gets 412. Without `If-Match` it filters nothing.
 */
export const atVersion = (expected: Date | undefined) => (expected ? { updatedAt: expected } : {});

/** After a write filtered with `atVersion`: nothing written means the record moved on (412). */
export function assertWritten(count: number, expected: Date | undefined) {
  if (expected && count === 0) {
    throw new PreconditionFailedException({
      code: ErrorCode.RECORD_CHANGED,
      message: RECORD_CHANGED_MESSAGE,
    });
  }
}
