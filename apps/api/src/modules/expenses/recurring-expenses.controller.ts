import { type RecurringExpense, type RecurringPayment, RecurringStatus } from "@automate/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import { IsoDatePipe } from "@/common/pipes/iso-date.pipe";
import { IfMatch, Preconditioned } from "@/common/sync/preconditions";
import { RecordOwner, VehicleAccess } from "@/modules/vehicles/access/vehicle-access.decorator";
import { inBody, inQuery, ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import {
  CreateRecurringExpenseDto,
  PayRecurringDto,
  PostponeRecurringDto,
  RecurringListQueryDto,
  RecurringPaymentsQueryDto,
  UpdateRecurringExpenseDto,
} from "./dto/recurring.dto";
import { RECURRING_EXPENSE_SCHEMA, RECURRING_PAYMENT_SCHEMA } from "./expenses.constants";
import { RecurringExpensesService } from "./recurring-expenses.service";

/** Recurring payments: schedules, and each due date paid, skipped or postponed. */
@ApiTags("recurring-expenses")
@ApiBearerAuth()
@Controller("recurring-expenses")
export class RecurringExpensesController {
  constructor(private readonly recurring: RecurringExpensesService) {}

  @Get()
  @VehicleAccess("finance.read", inQuery)
  @ApiOperation({ summary: "Recurring payment schedules, each with its next due date" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Query() query: RecurringListQueryDto,
  ): Promise<Paginated<RecurringExpense>> {
    return this.recurring.list(user.id, query);
  }

  @Post()
  @VehicleAccess("finance.manage", inBody)
  @ApiOperation({ summary: "Add a recurring payment (a schedule, not a payment)" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Body() body: CreateRecurringExpenseDto,
  ): Promise<RecurringExpense> {
    return this.recurring.create(user.id, body);
  }

  @Get("payments")
  @VehicleAccess("finance.read", inQuery)
  @ApiOperation({
    summary: "Due dates: upcoming (overdue, due, scheduled) or history (paid, skipped)",
  })
  @ApiEnvelopeResponse(RECURRING_PAYMENT_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  payments(
    @RecordOwner() user: { id: string },
    @Query() query: RecurringPaymentsQueryDto,
  ): Promise<Paginated<RecurringPayment>> {
    return this.recurring.payments(user.id, query);
  }

  @Get(":id")
  @VehicleAccess("finance.read", ofRecord("recurringExpense"))
  @ApiOperation({ summary: "One recurring payment schedule" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<RecurringExpense> {
    return this.recurring.get(user.id, id);
  }

  @Patch(":id")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @ApiOperation({ summary: "Update a schedule (a loan's EMI schedule follows the loan)" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  @Preconditioned()
  update(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateRecurringExpenseDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<RecurringExpense> {
    return this.recurring.update(user.id, id, body, expected);
  }

  @Delete(":id")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a schedule (recorded payments stay as expenses)" })
  @ApiErrorResponses(400, 401, 404, 409)
  @Preconditioned()
  remove(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.recurring.remove(user.id, id, expected);
  }

  @Post(":id/pause")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Pause: nothing falls due until it's resumed" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  pause(@RecordOwner() user: { id: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.recurring.setStatus(user.id, id, RecurringStatus.PAUSED);
  }

  @Post(":id/resume")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Resume: due dates count again from today" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  resume(@RecordOwner() user: { id: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.recurring.setStatus(user.id, id, RecurringStatus.ACTIVE);
  }

  @Post(":id/cancel")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Cancel for good: no more due dates; recorded payments stay" })
  @ApiEnvelopeResponse(RECURRING_EXPENSE_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  cancel(@RecordOwner() user: { id: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.recurring.setStatus(user.id, id, RecurringStatus.CANCELLED);
  }

  @Post(":id/payments/:dueDate/pay")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Mark a due date paid: records its expense, once" })
  @ApiEnvelopeResponse(RECURRING_PAYMENT_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  pay(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Param("dueDate", IsoDatePipe) dueDate: string,
    @Body() body: PayRecurringDto,
  ): Promise<RecurringPayment> {
    return this.recurring.pay(user.id, id, dueDate, body);
  }

  @Post(":id/payments/:dueDate/skip")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Skip a due date (nothing is owed for it)" })
  @ApiEnvelopeResponse(RECURRING_PAYMENT_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  skip(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Param("dueDate", IsoDatePipe) dueDate: string,
  ): Promise<RecurringPayment> {
    return this.recurring.skip(user.id, id, dueDate);
  }

  @Post(":id/payments/:dueDate/postpone")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Postpone a due date to a later day" })
  @ApiEnvelopeResponse(RECURRING_PAYMENT_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  postpone(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Param("dueDate", IsoDatePipe) dueDate: string,
    @Body() body: PostponeRecurringDto,
  ): Promise<RecurringPayment> {
    return this.recurring.postpone(user.id, id, dueDate, body);
  }

  @Delete(":id/payments/:dueDate")
  @VehicleAccess("finance.manage", ofRecord("recurringExpense"), { log: "updated" })
  @ApiOperation({ summary: "Undo a skip or a postponement (a paid date: delete its expense)" })
  @ApiEnvelopeResponse(RECURRING_PAYMENT_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  reset(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Param("dueDate", IsoDatePipe) dueDate: string,
  ): Promise<RecurringPayment> {
    return this.recurring.reset(user.id, id, dueDate);
  }
}
