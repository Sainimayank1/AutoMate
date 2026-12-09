import {
  createFuelEntrySchema,
  fuelEntryListQuerySchema,
  fuelFiltersSchema,
  fuelLocationQuerySchema,
  fuelStationLinkSchema,
  stationCandidatesQuerySchema,
  stationListQuerySchema,
  stationNameSchema,
  updateFuelEntrySchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class CreateFuelEntryDto extends createZodDto(createFuelEntrySchema) {}
export class UpdateFuelEntryDto extends createZodDto(updateFuelEntrySchema) {}
export class FuelEntryListQueryDto extends createZodDto(fuelEntryListQuerySchema) {}
export class FuelLocationQueryDto extends createZodDto(fuelLocationQuerySchema) {}
export class FuelStationLinkDto extends createZodDto(fuelStationLinkSchema) {}
export class FuelFiltersDto extends createZodDto(fuelFiltersSchema) {}
export class StationNameDto extends createZodDto(stationNameSchema) {}
export class StationListQueryDto extends createZodDto(stationListQuerySchema) {}
export class StationCandidatesQueryDto extends createZodDto(stationCandidatesQuerySchema) {}
