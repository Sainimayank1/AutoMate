import {
  type AssistantAnswer,
  type AssistantExchange,
  assistantHistoryQuerySchema,
  assistantQuestionSchema,
  type AssistantStatus,
  type AssistantStreamEvent,
} from "@automate/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { createZodDto } from "nestjs-zod";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import { AssistantService } from "./assistant.service";

class AssistantQuestionDto extends createZodDto(assistantQuestionSchema) {}
class AssistantHistoryQueryDto extends createZodDto(assistantHistoryQuerySchema) {}

/** Each answer runs an LLM: a person asks a few a minute, not dozens. */
const ASK_RATE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

const MANUAL_SCHEMA = {
  type: "object",
  nullable: true,
  properties: {
    id: { type: "string", format: "uuid" },
    title: { type: "string", example: "Maruti Suzuki Victoris owner's manual" },
    make: { type: "string", example: "Maruti Suzuki" },
    model: { type: "string", example: "victoris" },
    yearFrom: { type: "integer", nullable: true, example: 2025 },
    yearTo: { type: "integer", nullable: true, example: null },
  },
} as const;

const SOURCE_SCHEMA = {
  type: "object",
  properties: {
    citation: { type: "integer", example: 1 },
    page: { type: "integer", nullable: true, example: 636 },
    section: { type: "string", nullable: true },
    excerpt: { type: "string" },
  },
} as const;

const EXCHANGE_PROPERTIES = {
  id: { type: "string", format: "uuid" },
  question: { type: "string", example: "How big is the fuel tank?" },
  answer: { type: "string", example: "The fuel tank holds 45 L [1]." },
  answered: { type: "boolean" },
  sources: { type: "array", items: SOURCE_SCHEMA },
  createdAt: { type: "string", format: "date-time" },
} as const;

@ApiTags("assistant")
@ApiBearerAuth()
@Controller("vehicles/:vehicleId/assistant")
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get()
  @ApiOperation({
    summary: "Whether questions can be asked about this vehicle, and from which manual",
  })
  @ApiEnvelopeResponse({
    type: "object",
    properties: { configured: { type: "boolean" }, manual: MANUAL_SCHEMA },
  })
  @ApiErrorResponses(400, 401, 404)
  status(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
  ): Promise<AssistantStatus> {
    return this.assistant.status(user.id, vehicleId);
  }

  /** POST: questions can be personal and request URLs are logged (bodies never are). */
  @Post("questions")
  @HttpCode(HttpStatus.OK)
  @Throttle(ASK_RATE_LIMIT)
  @ApiOperation({ summary: "An answer from the vehicle's owner's manual, with the pages it used" })
  @ApiEnvelopeResponse({
    type: "object",
    properties: { ...EXCHANGE_PROPERTIES, manual: { ...MANUAL_SCHEMA, nullable: false } },
  })
  @ApiErrorResponses(400, 401, 404, 409, 429, 503)
  ask(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: AssistantQuestionDto,
  ): Promise<AssistantAnswer> {
    return this.assistant.ask(user.id, vehicleId, body.question);
  }

  /**
   * The answer as it's written, as server-sent events (`AssistantStreamEvent`): `sources`, then
   * `token` pieces, then `done` with the saved exchange, or `error`. Refusals come before the
   * stream, as normal JSON errors.
   */
  @Post("questions/stream")
  @HttpCode(HttpStatus.OK)
  @Throttle(ASK_RATE_LIMIT)
  @ApiOperation({ summary: "Like POST questions, streamed as server-sent events" })
  @ApiProduces("text/event-stream")
  @ApiOkResponse({ description: "text/event-stream of sources, token, done and error events" })
  @ApiErrorResponses(400, 401, 404, 409, 429, 503)
  async askStream(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: AssistantQuestionDto,
    @Res() res: Response,
  ): Promise<void> {
    const abort = new AbortController();
    res.on("close", () => abort.abort()); // the user went away: stop the answer
    const events = await this.assistant.askStream(user.id, vehicleId, body.question, abort.signal);
    res.status(HttpStatus.OK).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform", // no-transform: never compressed, which would hold it back
      "X-Accel-Buffering": "no", // proxies must not hold the stream back
    });
    res.flushHeaders();
    const send = ({ event, data }: AssistantStreamEvent) =>
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      for await (const event of events) send(event);
    } catch (error) {
      if (!abort.signal.aborted) {
        send({
          event: "error",
          data: {
            message:
              error instanceof HttpException
                ? error.message
                : "Something went wrong. Please try again.",
          },
        });
      }
    } finally {
      res.end();
    }
  }

  @Get("questions")
  @ApiOperation({ summary: "The vehicle's questions and answers, newest first, a page at a time" })
  @ApiEnvelopeResponse({ type: "object", properties: EXCHANGE_PROPERTIES }, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  history(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: AssistantHistoryQueryDto,
  ): Promise<Paginated<AssistantExchange>> {
    return this.assistant.history(user.id, vehicleId, query);
  }

  @Delete("questions")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Clear the vehicle's questions and answers" })
  @ApiErrorResponses(400, 401, 404)
  clearHistory(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
  ): Promise<void> {
    return this.assistant.clearHistory(user.id, vehicleId);
  }
}
