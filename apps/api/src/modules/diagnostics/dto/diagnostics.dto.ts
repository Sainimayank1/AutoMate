import {
  createDiagnosticScanSchema,
  diagnosticScanListQuerySchema,
  paginationQuerySchema,
  updateDiagnosticScanSchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class CreateDiagnosticScanDto extends createZodDto(createDiagnosticScanSchema) {}
export class UpdateDiagnosticScanDto extends createZodDto(updateDiagnosticScanSchema) {}
export class DiagnosticScanListQueryDto extends createZodDto(diagnosticScanListQuerySchema) {}
export class DiagnosticCodeListQueryDto extends createZodDto(paginationQuerySchema) {}
