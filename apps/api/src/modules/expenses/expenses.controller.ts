import type {
  BulkResult,
  Expense,
  ExpenseDetail,
  ExpenseImportPreview,
  ExpenseImportResult,
  ExpenseInsights,
  ExpenseReport,
  ExpenseSummary,
  ExpenseTrend,
  OwnershipCost,
} from "@automate/shared";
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
import { IfMatch, Preconditioned } from "@/common/sync/preconditions";
import { RecordOwner, VehicleAccess } from "@/modules/vehicles/access/vehicle-access.decorator";
import {
  inAllocation,
  inBody,
  inQuery,
  ofRecord,
  ofRecords,
} from "@/modules/vehicles/access/vehicle-access.locators";

import {
  BulkExpenseIdsDto,
  BulkRecategoriseDto,
  CreateExpenseDto,
  CreateRefundDto,
  ExpenseImportDto,
  ExpenseInsightsQueryDto,
  ExpenseListQueryDto,
  ExpenseSummaryQueryDto,
  OwnershipQueryDto,
  UpdateExpenseDto,
} from "./dto/expense.dto";
import { ExpenseImportService } from "./expense-import.service";
import { ExpenseInsightsService } from "./expense-insights.service";
import {
  BULK_RESULT_SCHEMA,
  EXPENSE_DETAIL_SCHEMA,
  EXPENSE_IMPORT_PREVIEW_SCHEMA,
  EXPENSE_IMPORT_RESULT_SCHEMA,
  EXPENSE_INSIGHTS_SCHEMA,
  EXPENSE_REPORT_SCHEMA,
  EXPENSE_SCHEMA,
  EXPENSE_SUMMARY_SCHEMA,
  EXPENSE_TREND_SCHEMA,
  OWNERSHIP_COST_SCHEMA,
} from "./expenses.constants";
import { ExpensesService } from "./expenses.service";
import { OwnershipService } from "./ownership.service";

/** Expenses across all the user's vehicles (`?vehicleId=` narrows to one). */
@ApiTags("expenses")
@ApiBearerAuth()
@Controller("expenses")
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly ownershipCost: OwnershipService,
    private readonly expenseInsights: ExpenseInsightsService,
    private readonly importer: ExpenseImportService,
  ) {}

  @Get()
  @VehicleAccess("expense.read", inQuery)
  @ApiOperation({ summary: "Expenses, newest first, filtered and a page at a time" })
  @ApiEnvelopeResponse(EXPENSE_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401)
  list(
    @RecordOwner() user: { id: string },
    @Query() query: ExpenseListQueryDto,
  ): Promise<Paginated<Expense>> {
    return this.expenses.list(user.id, query);
  }

  @Post()
  @VehicleAccess("expense.create", inAllocation)
  @ApiOperation({ summary: "Add an expense (one vehicle, or shared across several)" })
  @ApiEnvelopeResponse(EXPENSE_DETAIL_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Body() body: CreateExpenseDto,
  ): Promise<ExpenseDetail> {
    return this.expenses.create(user.id, body);
  }

  // Declared before `:id` routes so "summary" and "bulk" are never read as ids.
  @Get("summary")
  @VehicleAccess("expense.read", inQuery)
  @ApiOperation({ summary: "Overview figures for this month and year (one vehicle or all)" })
  @ApiEnvelopeResponse(EXPENSE_SUMMARY_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  summary(
    @RecordOwner() user: { id: string },
    @Query() query: ExpenseSummaryQueryDto,
  ): Promise<ExpenseSummary> {
    return this.expenses.summary(user.id, query);
  }

  @Get("trend")
  @VehicleAccess("expense.read", inQuery)
  @ApiOperation({ summary: "The last 12 months by chart group, beside the same months a year ago" })
  @ApiEnvelopeResponse(EXPENSE_TREND_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  trend(
    @RecordOwner() user: { id: string },
    @Query() query: ExpenseSummaryQueryDto,
  ): Promise<ExpenseTrend> {
    return this.expenses.trend(user.id, query);
  }

  @Get("ownership")
  @VehicleAccess("finance.read", inQuery)
  @ApiOperation({
    summary: "Operating, cash outflow and economic ownership cost (depreciation estimated)",
  })
  @ApiEnvelopeResponse(OWNERSHIP_COST_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  ownership(
    @RecordOwner() user: { id: string },
    @Query() query: OwnershipQueryDto,
  ): Promise<OwnershipCost> {
    return this.ownershipCost.cost(user.id, query);
  }

  @Get("insights")
  @VehicleAccess("expense.read", inQuery)
  @ApiOperation({
    summary: "Budgets past their limit, categories above their usual, duplicates, large one-offs",
  })
  @ApiEnvelopeResponse(EXPENSE_INSIGHTS_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  insights(
    @RecordOwner() user: { id: string },
    @Query() query: ExpenseInsightsQueryDto,
  ): Promise<ExpenseInsights> {
    return this.expenseInsights.insights(user.id, query);
  }

  @Get("report")
  @VehicleAccess("finance.read", inQuery)
  @ApiOperation({ summary: "The printable report: ownership figures, by category and by month" })
  @ApiEnvelopeResponse(EXPENSE_REPORT_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  report(
    @RecordOwner() user: { id: string },
    @Query() query: OwnershipQueryDto,
  ): Promise<ExpenseReport> {
    return this.ownershipCost.report(user.id, query);
  }

  @Post("import/preview")
  @VehicleAccess("expense.create", inBody, { log: false })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Check a CSV before importing: counts and the rows that need a look" })
  @ApiEnvelopeResponse(EXPENSE_IMPORT_PREVIEW_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  previewImport(
    @RecordOwner() user: { id: string },
    @Body() body: ExpenseImportDto,
  ): Promise<ExpenseImportPreview> {
    return this.importer.preview(user.id, body);
  }

  @Post("import")
  @VehicleAccess("expense.create", inBody)
  @ApiOperation({ summary: "Import a CSV's ready rows (and duplicates when asked) in one go" })
  @ApiEnvelopeResponse(EXPENSE_IMPORT_RESULT_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  import(
    @RecordOwner() user: { id: string },
    @Body() body: ExpenseImportDto,
  ): Promise<ExpenseImportResult> {
    return this.importer.commit(user.id, body);
  }

  @Post("bulk/delete")
  @VehicleAccess("expense.delete", ofRecords("expense"), { log: "deleted" })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Delete several expenses (linked ones are skipped)" })
  @ApiEnvelopeResponse(BULK_RESULT_SCHEMA)
  @ApiErrorResponses(400, 401)
  bulkDelete(
    @RecordOwner() user: { id: string },
    @Body() body: BulkExpenseIdsDto,
  ): Promise<BulkResult> {
    return this.expenses.bulkDelete(user.id, body.ids);
  }

  @Post("bulk/category")
  @VehicleAccess("expense.update", ofRecords("expense"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Move several expenses to another category (linked ones are skipped)" })
  @ApiEnvelopeResponse(BULK_RESULT_SCHEMA)
  @ApiErrorResponses(400, 401)
  bulkRecategorise(
    @RecordOwner() user: { id: string },
    @Body() body: BulkRecategoriseDto,
  ): Promise<BulkResult> {
    return this.expenses.bulkRecategorise(user.id, body);
  }

  @Get(":id")
  @VehicleAccess("expense.read", ofRecord("expense"))
  @ApiOperation({ summary: "One expense with its refunds and shared group" })
  @ApiEnvelopeResponse(EXPENSE_DETAIL_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<ExpenseDetail> {
    return this.expenses.get(user.id, id);
  }

  @Patch(":id")
  @VehicleAccess("expense.update", ofRecord("expense"))
  @Preconditioned()
  @ApiOperation({
    summary: "Update an expense (a shared one as a whole; linked ones are read-only)",
  })
  @ApiEnvelopeResponse(EXPENSE_DETAIL_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  update(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateExpenseDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<ExpenseDetail> {
    return this.expenses.update(user.id, id, body, expected);
  }

  @Delete(":id")
  @VehicleAccess("expense.delete", ofRecord("expense"))
  @Preconditioned()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete an expense (with its refunds, and its whole shared group)" })
  @ApiErrorResponses(400, 401, 404, 409)
  remove(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.expenses.remove(user.id, id, expected);
  }

  @Post(":id/refunds")
  @VehicleAccess("expense.update", ofRecord("expense"))
  @ApiOperation({ summary: "Record a refund, reimbursement or adjustment against an expense" })
  @ApiEnvelopeResponse(EXPENSE_DETAIL_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  refund(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: CreateRefundDto,
  ): Promise<ExpenseDetail> {
    return this.expenses.refund(user.id, id, body);
  }
}
