import {
  createInvitationSchema,
  invitationTokenSchema,
  sharingListQuerySchema,
  updateMemberSchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class CreateInvitationDto extends createZodDto(createInvitationSchema) {}
export class UpdateMemberDto extends createZodDto(updateMemberSchema) {}
export class InvitationTokenDto extends createZodDto(invitationTokenSchema) {}
export class SharingListQueryDto extends createZodDto(sharingListQuerySchema) {}
