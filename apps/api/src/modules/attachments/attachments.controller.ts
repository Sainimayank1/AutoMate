import type { Attachment, FileLink, UploadSlot } from "@automate/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import {
  DOCUMENT_FILE_SCHEMA,
  FILE_LINK_SCHEMA,
  UPLOAD_SLOT_SCHEMA,
} from "@/modules/documents/documents.constants";
import { RecordOwner, VehicleAccess } from "@/modules/vehicles/access/vehicle-access.decorator";
import { ofFile, ofFileOwner } from "@/modules/vehicles/access/vehicle-access.locators";

import { AttachmentsService } from "./attachments.service";
import {
  AttachmentListQueryDto,
  CreateAttachmentUploadDto,
  FileLinkQueryDto,
} from "./dto/attachments.dto";

/** Receipts and files on expenses, service records, tracked parts and inspections. */
@ApiTags("attachments")
@ApiBearerAuth()
@Controller("attachments")
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Get()
  @VehicleAccess("vehicle.read", ofFileOwner)
  @ApiOperation({ summary: "A record's files, oldest first" })
  @ApiEnvelopeResponse(DOCUMENT_FILE_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Query() query: AttachmentListQueryDto,
  ): Promise<Paginated<Attachment>> {
    return this.attachments.list(user.id, query);
  }

  @Post("uploads")
  @VehicleAccess("vehicle.update", ofFileOwner, { log: false })
  @ApiOperation({ summary: "Announce a file: a short-lived link to PUT it straight to storage" })
  @ApiEnvelopeResponse(UPLOAD_SLOT_SCHEMA, { status: 201 })
  @ApiErrorResponses(400, 401, 404, 503)
  createUpload(
    @RecordOwner() user: { id: string },
    @Body() body: CreateAttachmentUploadDto,
  ): Promise<UploadSlot> {
    return this.attachments.createUpload(user.id, body);
  }

  @Post("uploads/:fileId/confirm")
  @VehicleAccess("vehicle.update", ofFile("fileId"), { log: false })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Confirm an upload: it arrived, with the size and type announced" })
  @ApiEnvelopeResponse(DOCUMENT_FILE_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 503)
  confirm(
    @RecordOwner() user: { id: string },
    @Param("fileId", ParseUUIDPipe) fileId: string,
  ): Promise<Attachment> {
    return this.attachments.confirm(user.id, fileId);
  }

  @Get(":id/link")
  @VehicleAccess("vehicle.read", ofFile("id"))
  @ApiOperation({ summary: "A link to view or download the file, valid for five minutes" })
  @ApiEnvelopeResponse(FILE_LINK_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 503)
  link(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FileLinkQueryDto,
  ): Promise<FileLink> {
    return this.attachments.link(user.id, id, query.size);
  }

  @Delete(":id")
  @VehicleAccess("vehicle.update", ofFile("id"), { log: false })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a file" })
  @ApiErrorResponses(400, 401, 404)
  remove(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.attachments.remove(user.id, id);
  }
}
