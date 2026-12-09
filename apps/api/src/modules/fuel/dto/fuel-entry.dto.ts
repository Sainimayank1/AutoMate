import {
  createFuelEntrySchema,
  fuelEntryListQuerySchema,
  fuelLocationQuerySchema,
  updateFuelEntrySchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class CreateFuelEntryDto extends createZodDto(createFuelEntrySchema) {}
export class UpdateFuelEntryDto extends createZodDto(updateFuelEntrySchema) {}
export class FuelEntryListQueryDto extends createZodDto(fuelEntryListQuerySchema) {}
export class FuelLocationQueryDto extends createZodDto(fuelLocationQuerySchema) {}
