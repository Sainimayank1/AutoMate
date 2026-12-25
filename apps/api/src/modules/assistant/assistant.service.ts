import type {
  AssistantAnswer,
  AssistantExchange,
  AssistantHistoryQuery,
  AssistantSource,
  AssistantStatus,
  AssistantStreamEvent,
  VehicleManual,
} from "@automate/shared";
import { pageMeta } from "@automate/shared";
import { ConflictException, Injectable, ServiceUnavailableException } from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import type {
  AssistantQuestion,
  Prisma,
  VehicleManual as VehicleManualRow,
} from "@/generated/prisma/client";
import { VehicleAccessService } from "@/modules/vehicles/access/vehicle-access.service";

import { pickManual } from "./manual-match";
import {
  ASSISTANT_NOT_SET_UP,
  isAnswered,
  type RagAnswer,
  RagClient,
  type RagStreamEvent,
} from "./rag.client";

export const NO_MANUAL = "There's no owner's manual for this car yet.";

const toVehicleManual = (row: VehicleManualRow): VehicleManual => ({
  id: row.id,
  title: row.title,
  make: row.make,
  model: row.model,
  yearFrom: row.yearFrom,
  yearTo: row.yearTo,
});

const toExchange = (row: AssistantQuestion): AssistantExchange => ({
  id: row.id,
  question: row.question,
  answer: row.answer,
  answered: row.answered,
  sources: row.sources as unknown as AssistantSource[],
  createdAt: row.createdAt.toISOString(),
});

/**
 * Questions about a vehicle, answered from its owner's manual, and the vehicle's history of them
 * (docs/architecture/assistant.md). Each person's questions are their own, also on a shared vehicle;
 * the RAG service gets the manual and the question, never a record.
 */
@Injectable()
export class AssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
    private readonly rag: RagClient,
  ) {}

  async status(userId: string, vehicleId: string): Promise<AssistantStatus> {
    const manual = await this.manualFor(userId, vehicleId);
    return { configured: this.rag.configured, manual: manual && toVehicleManual(manual) };
  }

  async ask(userId: string, vehicleId: string, question: string): Promise<AssistantAnswer> {
    const manual = await this.ready(userId, vehicleId);
    const answer = await this.rag.ask(manual.documentId, question);
    const row = await this.save(userId, vehicleId, question, answer);
    return { ...toExchange(row), manual: toVehicleManual(manual) };
  }

  /**
   * Like `ask`, as events while the answer is written. Every refusal (404, 503, 409) and a RAG
   * service that won't answer throw before the first event, so they stay normal HTTP errors.
   */
  async askStream(
    userId: string,
    vehicleId: string,
    question: string,
    signal: AbortSignal,
  ): Promise<AsyncGenerator<AssistantStreamEvent>> {
    const manual = await this.ready(userId, vehicleId);
    const upstream = await this.rag.stream(manual.documentId, question, signal);
    return this.relay(userId, vehicleId, question, toVehicleManual(manual), upstream);
  }

  async history(
    userId: string,
    vehicleId: string,
    query: AssistantHistoryQuery,
  ): Promise<Paginated<AssistantExchange>> {
    await this.access.require(userId, vehicleId, "assistant.use");
    const where: Prisma.AssistantQuestionWhereInput = { userId, vehicleId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assistantQuestion.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(query),
      }),
      this.prisma.assistantQuestion.count({ where }),
    ]);
    return new Paginated(rows.map(toExchange), pageMeta(query, total));
  }

  async clearHistory(userId: string, vehicleId: string): Promise<void> {
    await this.access.require(userId, vehicleId, "assistant.use");
    await this.prisma.assistantQuestion.deleteMany({ where: { userId, vehicleId } });
  }

  /** Only a finished answer is kept: a stopped or failed one isn't saved. */
  private async *relay(
    userId: string,
    vehicleId: string,
    question: string,
    manual: VehicleManual,
    upstream: AsyncGenerator<RagStreamEvent>,
  ): AsyncGenerator<AssistantStreamEvent> {
    let sources: AssistantSource[] = [];
    let answer = "";
    for await (const item of upstream) {
      if (item.event === "sources") {
        sources = item.sources;
        yield { event: "sources", data: { sources, manual } };
      } else {
        answer += item.text;
        yield { event: "token", data: { text: item.text } };
      }
    }
    const text = answer.trim();
    const row = await this.save(userId, vehicleId, question, {
      answer: text,
      answered: isAnswered(text),
      sources,
    });
    yield { event: "done", data: toExchange(row) };
  }

  private save(userId: string, vehicleId: string, question: string, answer: RagAnswer) {
    return this.prisma.assistantQuestion.create({
      data: {
        userId,
        vehicleId,
        question,
        ...answer,
        sources: answer.sources as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /** The vehicle's manual, once the vehicle is the user's and the server can answer. */
  private async ready(userId: string, vehicleId: string): Promise<VehicleManualRow> {
    const manual = await this.manualFor(userId, vehicleId);
    if (!this.rag.configured) throw new ServiceUnavailableException(ASSISTANT_NOT_SET_UP);
    if (!manual) throw new ConflictException(NO_MANUAL);
    return manual;
  }

  /** Access first: a vehicle the user can't reach is 404 whatever the assistant's state. */
  private async manualFor(userId: string, vehicleId: string): Promise<VehicleManualRow | null> {
    const { vehicle } = await this.access.require(userId, vehicleId, "assistant.use");
    const manuals = await this.prisma.vehicleManual.findMany({
      where: { make: { equals: vehicle.make.trim(), mode: "insensitive" } },
    });
    return pickManual(manuals, vehicle);
  }
}
