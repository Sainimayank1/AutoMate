import type { AssistantAnswer, AssistantStatus, VehicleManual } from "@automate/shared";
import { ConflictException, Injectable, ServiceUnavailableException } from "@nestjs/common";

import { PrismaService } from "@/database/prisma.service";
import type { VehicleManual as VehicleManualRow } from "@/generated/prisma/client";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";

import { pickManual } from "./manual-match";
import { ASSISTANT_NOT_SET_UP, RagClient } from "./rag.client";

export const NO_MANUAL = "There's no owner's manual for this car yet.";

const toVehicleManual = (row: VehicleManualRow): VehicleManual => ({
  id: row.id,
  title: row.title,
  make: row.make,
  model: row.model,
  yearFrom: row.yearFrom,
  yearTo: row.yearTo,
});

/** Questions about a vehicle, answered from its owner's manual (docs/architecture/assistant.md). */
@Injectable()
export class AssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly rag: RagClient,
  ) {}

  async status(userId: string, vehicleId: string): Promise<AssistantStatus> {
    const manual = await this.manualFor(userId, vehicleId);
    return { configured: this.rag.configured, manual: manual && toVehicleManual(manual) };
  }

  async ask(userId: string, vehicleId: string, question: string): Promise<AssistantAnswer> {
    const manual = await this.manualFor(userId, vehicleId);
    if (!this.rag.configured) throw new ServiceUnavailableException(ASSISTANT_NOT_SET_UP);
    if (!manual) throw new ConflictException(NO_MANUAL);
    return {
      ...(await this.rag.ask(manual.documentId, question)),
      manual: toVehicleManual(manual),
    };
  }

  /** Ownership first: another account's vehicle is 404 whatever the assistant's state. */
  private async manualFor(userId: string, vehicleId: string): Promise<VehicleManualRow | null> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const manuals = await this.prisma.vehicleManual.findMany({
      where: { make: { equals: vehicle.make.trim(), mode: "insensitive" } },
    });
    return pickManual(manuals, vehicle);
  }
}
