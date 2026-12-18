import {
  type AssistantAnswer,
  assistantQuestionSchema,
  type AssistantStatus,
} from "@automate/shared";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { createZodDto } from "nestjs-zod";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import { AssistantService } from "./assistant.service";

class AssistantQuestionDto extends createZodDto(assistantQuestionSchema) {}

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
    properties: {
      answer: { type: "string", example: "The fuel tank holds 45 L [1]." },
      answered: { type: "boolean" },
      sources: {
        type: "array",
        items: {
          type: "object",
          properties: {
            citation: { type: "integer", example: 1 },
            page: { type: "integer", nullable: true, example: 636 },
            section: { type: "string", nullable: true },
            excerpt: { type: "string" },
          },
        },
      },
      manual: { ...MANUAL_SCHEMA, nullable: false },
    },
  })
  @ApiErrorResponses(400, 401, 404, 409, 429, 503)
  ask(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: AssistantQuestionDto,
  ): Promise<AssistantAnswer> {
    return this.assistant.ask(user.id, vehicleId, body.question);
  }
}
