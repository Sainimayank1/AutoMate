import {
  createTransferSchema,
  transferDecisionSchema,
  transferListQuerySchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class CreateTransferDto extends createZodDto(createTransferSchema) {}
export class TransferListQueryDto extends createZodDto(transferListQuerySchema) {}
export class TransferDecisionDto extends createZodDto(transferDecisionSchema) {}
