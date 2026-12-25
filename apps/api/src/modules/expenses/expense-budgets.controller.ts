import type { Budget } from "@automate/shared";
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
import { inBody, inQuery, ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import { BudgetListQueryDto, CreateBudgetDto, UpdateBudgetDto } from "./dto/recurring.dto";
import { ExpenseBudgetsService } from "./expense-budgets.service";
import { BUDGET_SCHEMA } from "./expenses.constants";

/** Budgets: a monthly or yearly limit per vehicle, overall or for one category. */
@ApiTags("expense-budgets")
@ApiBearerAuth()
@Controller("expense-budgets")
export class ExpenseBudgetsController {
  constructor(private readonly budgets: ExpenseBudgetsService) {}

  @Get()
  @VehicleAccess("finance.read", inQuery)
  @ApiOperation({ summary: "Budgets, each with what's been spent in its current month or year" })
  @ApiEnvelopeResponse(BUDGET_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Query() query: BudgetListQueryDto,
  ): Promise<Paginated<Budget>> {
    return this.budgets.list(user.id, query);
  }

  @Post()
  @VehicleAccess("finance.manage", inBody)
  @ApiOperation({ summary: "Set a budget (one per vehicle and category, or overall)" })
  @ApiEnvelopeResponse(BUDGET_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(@RecordOwner() user: { id: string }, @Body() body: CreateBudgetDto): Promise<Budget> {
    return this.budgets.create(user.id, body);
  }

  @Get(":id")
  @VehicleAccess("finance.read", ofRecord("expenseBudget"))
  @ApiOperation({ summary: "One budget" })
  @ApiEnvelopeResponse(BUDGET_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Budget> {
    return this.budgets.get(user.id, id);
  }

  @Patch(":id")
  @VehicleAccess("finance.manage", ofRecord("expenseBudget"))
  @ApiOperation({ summary: "Change the limit, period or alert (not the vehicle or category)" })
  @ApiEnvelopeResponse(BUDGET_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  @Preconditioned()
  update(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateBudgetDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<Budget> {
    return this.budgets.update(user.id, id, body, expected);
  }

  @Delete(":id")
  @VehicleAccess("finance.manage", ofRecord("expenseBudget"))
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a budget (no expense changes)" })
  @ApiErrorResponses(400, 401, 404)
  @Preconditioned()
  remove(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.budgets.remove(user.id, id, expected);
  }
}
