import {
  createFuelEntrySchema,
  fuelEntryListQuerySchema,
  fuelLocationQuerySchema,
  fuelStationLinkSchema,
  stationCandidatesQuerySchema,
  updateFuelEntrySchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class CreateFuelEntryDto extends createZodDto(createFuelEntrySchema) {}
export class UpdateFuelEntryDto extends createZodDto(updateFuelEntrySchema) {}
export class FuelEntryListQueryDto extends createZodDto(fuelEntryListQuerySchema) {}
export class FuelLocationQueryDto extends createZodDto(fuelLocationQuerySchema) {}
export class FuelStationLinkDto extends createZodDto(fuelStationLinkSchema) {}
export class StationCandidatesQueryDto extends createZodDto(stationCandidatesQuerySchema) {}
