import { Module } from "@nestjs/common";

import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { AssistantController } from "./assistant.controller";
import { AssistantService } from "./assistant.service";
import { RagClient } from "./rag.client";

@Module({
  imports: [VehiclesModule],
  controllers: [AssistantController],
  providers: [AssistantService, RagClient],
})
export class AssistantModule {}
