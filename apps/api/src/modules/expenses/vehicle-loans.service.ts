import {
  type CreateExpenseValues,
  createVehicleLoanSchema,
  type CreateVehicleLoanValues,
  ExpenseKind,
  type LoanExtraPaymentValues,
  LoanMethod,
  type LoanPayment,
  type LoanPaymentsQuery,
  LoanPaymentType,
  type LoanProgress,
  type LoanRateChangeValues,
  type LoanScheduleRow,
  type LoanSimulation,
  type LoanSimulationQuery,
  type LoanStatementValues,
  LoanStatus,
  pageMeta,
  type PaginationQuery,
  PaymentState,
  RecurrenceUnit,
  type UpdateVehicleLoanValues,
  type VehicleLoan,
  type VehicleLoanListQuery,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ZodValidationException } from "nestjs-zod";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { assertWritten, atVersion } from "@/common/sync/preconditions";
import { alreadyCreated } from "@/common/sync/replays";
import { PrismaService } from "@/database/prisma.service";
import { Prisma } from "@/generated/prisma/client";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { toDbDate } from "./expenses.mapper";
import { ExpensesService } from "./expenses.service";
import {
  type LoanExpense,
  paymentsByDay,
  PREPAYMENT_KEY,
  progressOf,
  simulationOf,
} from "./loan-progress";
import { amortise, balanceOn, type LoanTerms, type ScheduleEntry } from "./loan-schedule";
import { type Acted, stateOf } from "./recurrence";
import { trackedFrom } from "./tracking";

type Db = Prisma.TransactionClient | PrismaService;
const WITH = {
  rateChanges: true,
  statements: true,
  recurring: { include: { occurrences: true } },
} as const;
type LoanRow = Prisma.VehicleLoanGetPayload<{ include: typeof WITH }>;

const NOT_FOUND = "Loan not found";
const ZERO = new Prisma.Decimal(0);
const FINANCE_KEY = "FINANCE";
const EMI_KEY = "FINANCE.EMI";
const day = (value: Date) => value.toISOString().slice(0, 10);
const money = (value: Prisma.Decimal) => value.toFixed(2);
const fieldError = (field: string, message: string) => ({ message, details: [{ field, message }] });

/** A loan's schedule as worked out today, with what's been recorded against it. */
export type LoanPlan = {
  loan: LoanRow;
  /** What the rows were worked out from, recorded payments included. */
  terms: LoanTerms;
  rows: ScheduleEntry[];
  /** Every expense tagged with the loan. */
  payments: LoanExpense[];
  acted: Map<string, Acted>;
  /** EMIs before this aren't owed here (paid outside AutoMate before the loan was added). */
  trackedFrom: string;
};

/**
 * Vehicle loans (Expenses phase 4, docs/architecture/expenses.md §6): the terms, from which the
 * amortisation schedule is worked out each time (so a prepayment or a rate change shows at once).
 * EMIs are paid through the loan's recurring schedule; prepayments are Finance expenses tagged
 * with the loan. Nothing here is a payment until it's recorded as an expense.
 */
@Injectable()
export class VehicleLoansService {
  private readonly logger = new Logger(VehicleLoansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly expenses: ExpensesService,
    private readonly regional: RegionalService,
  ) {}

  async list(userId: string, query: VehicleLoanListQuery): Promise<Paginated<VehicleLoan>> {
    if (query.vehicleId) await this.vehicles.findOwned(userId, query.vehicleId);
    const where = { userId, ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.vehicleLoan.findMany({
        where,
        orderBy: [{ firstEmiDate: "desc" }, { id: "asc" }],
        select: { id: true },
        ...pageArgs(query),
      }),
      this.prisma.vehicleLoan.count({ where }),
    ]);
    const plans = await this.plans(
      userId,
      rows.map((row) => row.id),
    );
    const items = await Promise.all(rows.map((row) => this.present(plans.get(row.id)!)));
    return new Paginated(items, pageMeta(query, total));
  }

  async get(userId: string, id: string): Promise<VehicleLoan> {
    return this.present(await this.planOf(userId, id));
  }

  /** The loan and its EMI schedule (a monthly recurring payment in Finance · Vehicle EMI). */
  async create(userId: string, values: CreateVehicleLoanValues): Promise<VehicleLoan> {
    const id = await this.prisma.$transaction(async (tx) => {
      await this.activeVehicle(userId, values.vehicleId, tx);
      // A retried save (same client id, same vehicle) returns the loan it already made.
      const replayed = await alreadyCreated(tx, userId, values.id, (clientId) =>
        tx.vehicleLoan.findFirst({
          where: { id: clientId, userId, vehicleId: values.vehicleId },
          select: { id: true },
        }),
      );
      if (replayed) return replayed;
      const loan = await tx.vehicleLoan.create({
        data: { id: values.id, userId, ...loanData(values, await this.regional.today(userId)) },
      });
      const category = await this.financeCategory(tx, EMI_KEY);
      await tx.recurringExpense.create({
        data: {
          userId,
          vehicleId: values.vehicleId,
          loanId: loan.id,
          ...category,
          ...scheduleData(values),
          every: 1,
          unit: RecurrenceUnit.MONTH,
          // Past EMIs were paid outside AutoMate: they aren't owed here.
          activeFrom: toDbDate(trackedFrom(values.firstEmiDate, await this.regional.today(userId))),
        },
      });
      return loan.id;
    });
    this.logger.log(`Loan ${id} created`);
    return this.get(userId, id);
  }

  /** Merged onto the stored loan and checked whole; paid EMIs keep their expenses. */
  async update(
    userId: string,
    id: string,
    input: UpdateVehicleLoanValues,
    expected?: Date,
  ): Promise<VehicleLoan> {
    await this.prisma.$transaction(async (tx) => {
      const current = await this.owned(userId, id, tx);
      await this.activeVehicle(userId, current.vehicleId, tx);
      const parsed = createVehicleLoanSchema.safeParse({
        ...toInput(current, current.recurring),
        ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
      });
      if (!parsed.success) throw new ZodValidationException(parsed.error);
      if (parsed.data.method === LoanMethod.FLAT && current.rateChanges.length) {
        throw new ConflictException(
          fieldError("method", "A flat-rate loan has no rate changes. Delete them first."),
        );
      }
      const { count } = await tx.vehicleLoan.updateMany({
        where: { id, ...atVersion(expected) },
        data: loanData(parsed.data, await this.regional.today(userId)),
      });
      assertWritten(count, expected);
      await tx.recurringExpense.updateMany({
        where: { loanId: id },
        data: scheduleData(parsed.data),
      });
    });
    this.logger.log(`Loan ${id} updated`);
    return this.get(userId, id);
  }

  /** The loan and its EMI schedule go; EMIs and prepayments already paid stay as expenses. */
  async remove(userId: string, id: string, expected?: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const current = await this.owned(userId, id, tx);
      await this.activeVehicle(userId, current.vehicleId, tx);
      const { count } = await tx.vehicleLoan.deleteMany({ where: { id, ...atVersion(expected) } });
      assertWritten(count, expected);
    });
    this.logger.log(`Loan ${id} deleted`);
  }

  /** The amortisation schedule, a page at a time, with each EMI's payment state. */
  async schedule(
    userId: string,
    id: string,
    query: PaginationQuery,
  ): Promise<Paginated<LoanScheduleRow>> {
    const plan = await this.planOf(userId, id);
    const today = await this.regional.today(userId);
    const reminderDays = plan.loan.recurring?.reminderDays ?? 0;
    const tracked = plan.trackedFrom;
    const all = plan.rows.map((row) => {
      const acted = plan.acted.get(row.date);
      return {
        number: row.number,
        date: row.date,
        annualRate: money(row.annualRate),
        openingBalance: money(row.openingBalance),
        emi: money(row.emi),
        interest: money(row.interest),
        principal: money(row.principal),
        prepayment: money(row.prepayment),
        adjustment: money(row.adjustment),
        closingBalance: money(row.closingBalance),
        // Before tracking started and not recorded here: its state isn't known.
        state: !acted && row.date < tracked ? null : stateOf(row.date, acted, today, reminderDays),
        expenseId: acted?.expenseId ?? null,
      };
    });
    return Paginated.of(all, query);
  }

  async addRateChange(
    userId: string,
    id: string,
    values: LoanRateChangeValues,
  ): Promise<VehicleLoan> {
    await this.prisma.$transaction(async (tx) => {
      const loan = await this.owned(userId, id, tx);
      await this.activeVehicle(userId, loan.vehicleId, tx);
      // Sent again with its client id: the change it already added stands.
      const replayed = await alreadyCreated(tx, userId, values.id, (clientId) =>
        tx.loanRateChange.findFirst({ where: { id: clientId, loanId: id }, select: { id: true } }),
      );
      if (replayed) return;
      if (loan.method === LoanMethod.FLAT) {
        throw new ConflictException(
          fieldError("annualRate", "A flat-rate loan's rate is fixed for its whole tenure."),
        );
      }
      if (values.effectiveFrom <= day(loan.firstEmiDate)) {
        throw new BadRequestException(
          fieldError("effectiveFrom", "Choose a date after the first EMI, or edit the loan's rate"),
        );
      }
      if (loan.rateChanges.some((change) => day(change.effectiveFrom) === values.effectiveFrom)) {
        throw new ConflictException(
          fieldError("effectiveFrom", "There's already a rate change on this date"),
        );
      }
      await tx.loanRateChange.create({
        data: {
          id: values.id,
          loanId: id,
          effectiveFrom: toDbDate(values.effectiveFrom),
          annualRate: values.annualRate,
          keepEmi: values.keepEmi,
        },
      });
    });
    return this.get(userId, id);
  }

  async removeRateChange(userId: string, id: string, changeId: string): Promise<VehicleLoan> {
    await this.prisma.$transaction(async (tx) => {
      const loan = await this.owned(userId, id, tx);
      await this.activeVehicle(userId, loan.vehicleId, tx);
      const { count } = await tx.loanRateChange.deleteMany({ where: { id: changeId, loanId: id } });
      if (!count) throw new NotFoundException("Rate change not found");
    });
    return this.get(userId, id);
  }

  /** The loan as agreed beside the loan as it's being repaid, for the loan page's charts. */
  async progress(userId: string, id: string): Promise<LoanProgress> {
    const plan = await this.planOf(userId, id);
    const { loan, terms, rows, payments, trackedFrom } = plan;
    return progressOf({
      terms,
      rows,
      payments,
      planned:
        loan.extraMonthly && loan.extraFrom
          ? { amount: loan.extraMonthly, from: day(loan.extraFrom) }
          : null,
      interestPaid: total(beforeTracking(plan), (row) => row.interest).plus(
        total(payments, (item) => item.interest),
      ),
      trackedFrom,
      today: await this.regional.today(userId),
    });
  }

  /** What an extra payment would do. Only reads. */
  async simulate(userId: string, id: string, query: LoanSimulationQuery): Promise<LoanSimulation> {
    const { terms, rows } = await this.planOf(userId, id);
    return simulationOf(terms, rows, await this.regional.today(userId), query);
  }

  /** What was paid, a day at a time, newest first. */
  async payments(
    userId: string,
    id: string,
    query: LoanPaymentsQuery,
  ): Promise<Paginated<LoanPayment>> {
    const { payments } = await this.planOf(userId, id);
    const days = paymentsByDay(payments).filter(
      ({ type }) => !query.type || type === query.type || type === LoanPaymentType.COMBINED,
    );
    return Paginated.of(days, query);
  }

  /** Extra principal, saved as its expense (Finance · Part-prepayment) and nowhere else. */
  async recordExtra(
    userId: string,
    id: string,
    values: LoanExtraPaymentValues,
  ): Promise<VehicleLoan> {
    const plan = await this.planOf(userId, id);
    // Sent again with its client id: recorded once, whatever is owed by now.
    const replayed = await alreadyCreated(this.prisma, userId, values.id, (clientId) =>
      this.prisma.expense.findFirst({ where: { id: clientId, loanId: id }, select: { id: true } }),
    );
    if (!replayed) {
      const onDate = balanceOn(plan.terms, values.date);
      const now = outstandingNow(plan, await this.regional.today(userId));
      // A later statement already counts what was paid before it, so only that day's balance caps it.
      const restated = plan.terms.statements?.some((item) => item.date > values.date);
      await this.assertOwed(
        userId,
        "amount",
        values.amount,
        restated ? onDate : Prisma.Decimal.min(onDate, now),
      );
      await this.expenses.create(userId, {
        id: values.id,
        ...(await this.extraExpense(plan.loan, values, this.prisma)),
      });
    }
    this.logger.log(`Extra principal recorded on loan ${id}`);
    return this.get(userId, id);
  }

  /** The expense an extra principal payment is kept as. */
  async extraExpense(
    loan: Pick<LoanRow, "id" | "vehicleId" | "lender" | "accountNumber">,
    values: Omit<LoanExtraPaymentValues, "id">,
    db: Db,
  ): Promise<CreateExpenseValues> {
    const charges = new Prisma.Decimal(values.chargesAmount ?? 0);
    const { categoryId, subcategoryId } = await this.financeCategory(db, PREPAYMENT_KEY);
    if (!subcategoryId) throw new Error("The Finance categories are missing: run the seed");
    return {
      allocation: { mode: "single", vehicleId: loan.vehicleId },
      categoryId,
      subcategoryId,
      title: `${loan.lender} extra principal`,
      amount: money(charges.plus(values.amount)),
      principalAmount: values.amount,
      chargesAmount: charges.isZero() ? null : money(charges),
      date: values.date,
      paymentMethod: values.paymentMethod ?? null,
      notes: values.notes ?? null,
      loanId: loan.id,
      loanReference: loan.accountNumber,
    };
  }

  /** Extra principal can't be more than what's owed. */
  async assertOwed(userId: string, field: string, amount: string, owed: Prisma.Decimal) {
    if (owed.greaterThanOrEqualTo(amount)) return;
    const text = await this.regional.text(userId);
    throw new BadRequestException(
      fieldError(
        field,
        owed.greaterThan(0)
          ? `Only ${text.money(owed)} is owed then. Enter that much or less.`
          : "Nothing is owed on this loan then",
      ),
    );
  }

  /** The lender's own figure for a date: the schedule carries on from it, payments stay. */
  async addStatement(
    userId: string,
    id: string,
    values: LoanStatementValues,
  ): Promise<VehicleLoan> {
    await this.prisma.$transaction(async (tx) => {
      const { vehicleId } = await this.owned(userId, id, tx);
      await this.activeVehicle(userId, vehicleId, tx);
      const replayed = await alreadyCreated(tx, userId, values.id, (clientId) =>
        tx.loanStatement.findFirst({ where: { id: clientId, loanId: id }, select: { id: true } }),
      );
      if (replayed) return;
      const { terms } = (await this.plans(userId, [id], tx)).get(id)!;
      if (terms.statements!.some((statement) => statement.date === values.date)) {
        throw new ConflictException(
          fieldError("date", "There's already a bank balance for this date. Delete it first."),
        );
      }
      const statement = {
        date: values.date,
        outstanding: new Prisma.Decimal(values.outstanding),
        emi: values.emi ? new Prisma.Decimal(values.emi) : null,
      };
      const rate = terms.rateChanges
        .filter((change) => change.effectiveFrom <= values.date)
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        .at(-1)?.annualRate;
      const interest =
        terms.method === LoanMethod.FLAT
          ? terms.principal.times(terms.annualRate).div(1200)
          : statement.outstanding.times(rate ?? terms.annualRate).div(1200);
      if (statement.emi?.lessThanOrEqualTo(interest)) {
        throw new BadRequestException(
          fieldError("emi", "This EMI doesn't cover the month's interest. Check it again."),
        );
      }
      // A loan worked out as repaid months before has no schedule left to correct.
      const after = balanceOn(
        { ...terms, statements: [...terms.statements!, statement] },
        values.date,
      );
      if (!after.equals(statement.outstanding)) {
        throw new ConflictException(
          fieldError("date", "This loan is already repaid by then here. Check its payments first."),
        );
      }
      await tx.loanStatement.create({
        data: { id: values.id, loanId: id, ...statement, date: toDbDate(values.date) },
      });
    });
    this.logger.log(`Loan ${id}: lender's balance recorded`);
    return this.get(userId, id);
  }

  async removeStatement(userId: string, id: string, statementId: string): Promise<VehicleLoan> {
    await this.prisma.$transaction(async (tx) => {
      const loan = await this.owned(userId, id, tx);
      await this.activeVehicle(userId, loan.vehicleId, tx);
      const { count } = await tx.loanStatement.deleteMany({
        where: { id: statementId, loanId: id },
      });
      if (!count) throw new NotFoundException("Bank balance not found");
    });
    return this.get(userId, id);
  }

  private async planOf(userId: string, id: string): Promise<LoanPlan> {
    const plan = (await this.plans(userId, [id])).get(id);
    if (!plan) throw new NotFoundException(NOT_FOUND);
    return plan;
  }

  /** The loans' schedules as of now, with what's been recorded against each EMI. */
  async plans(userId: string, ids: string[], db: Db = this.prisma): Promise<Map<string, LoanPlan>> {
    if (!ids.length) return new Map();
    const [loans, expenses] = await Promise.all([
      db.vehicleLoan.findMany({
        where: { id: { in: ids }, userId },
        include: WITH,
      }),
      db.expense.findMany({
        where: { userId, loanId: { in: ids }, kind: ExpenseKind.EXPENSE },
        select: {
          id: true,
          loanId: true,
          date: true,
          title: true,
          notes: true,
          amount: true,
          principalAmount: true,
          interestAmount: true,
          chargesAmount: true,
          subcategory: { select: { key: true } },
        },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      }),
    ]);
    return new Map(
      loans.map((loan) => {
        const payments = expenses
          .filter((row) => row.loanId === loan.id)
          .map((row): LoanExpense => {
            const key = row.subcategory?.key ?? null;
            return {
              id: row.id,
              date: day(row.date),
              title: row.title,
              notes: row.notes,
              key,
              amount: row.amount,
              principal: row.principalAmount ?? (key === PREPAYMENT_KEY ? row.amount : ZERO),
              interest: row.interestAmount ?? ZERO,
              charges: row.chargesAmount ?? ZERO,
            };
          });
        const paidEmis = new Map<string, Prisma.Decimal>();
        for (const { dueDate, skipped, expenseId } of loan.recurring?.occurrences ?? []) {
          const payment = expenseId && payments.find((item) => item.id === expenseId);
          if (payment) paidEmis.set(day(dueDate), payment.principal.plus(payment.interest));
          else if (skipped) paidEmis.set(day(dueDate), ZERO);
        }
        const terms: LoanTerms = {
          principal: loan.principal,
          annualRate: loan.annualRate,
          tenureMonths: loan.tenureMonths,
          firstEmiDate: day(loan.firstEmiDate),
          method: loan.method,
          rateChanges: loan.rateChanges.map((change) => ({
            effectiveFrom: day(change.effectiveFrom),
            annualRate: change.annualRate,
            keepEmi: change.keepEmi,
          })),
          prepayments: payments
            .filter((item) => item.key === PREPAYMENT_KEY)
            .map((item) => ({ date: item.date, amount: item.principal })),
          prepaymentEffect: loan.prepaymentEffect,
          paidEmis,
          statements: loan.statements.map((statement) => ({
            date: day(statement.date),
            outstanding: statement.outstanding,
            emi: statement.emi,
          })),
        };
        const acted = new Map(
          (loan.recurring?.occurrences ?? []).map((occurrence) => [
            day(occurrence.dueDate),
            {
              dueDate: day(occurrence.dueDate),
              postponedTo: occurrence.postponedTo && day(occurrence.postponedTo),
              skipped: occurrence.skipped,
              expenseId: occurrence.expenseId,
            },
          ]),
        );
        const trackedFrom = loan.recurring
          ? day(loan.recurring.activeFrom)
          : day(loan.firstEmiDate);
        return [loan.id, { loan, terms, rows: amortise(terms), payments, acted, trackedFrom }];
      }),
    );
  }

  private async present(plan: LoanPlan): Promise<VehicleLoan> {
    const { loan, terms, rows, payments, acted, trackedFrom } = plan;
    const today = await this.regional.today(loan.userId);
    const paid = {
      principal: total(payments, (item) => item.principal),
      interest: total(payments, (item) => item.interest),
      charges: total(payments, (item) => item.charges),
    };
    const done = (row: ScheduleEntry) => {
      const recorded = acted.get(row.date);
      if (!recorded && row.date < trackedFrom) return true;
      const state = stateOf(row.date, recorded, today, 0);
      return state === PaymentState.PAID || state === PaymentState.SKIPPED;
    };
    const earlier = beforeTracking(plan);
    const earlierPrincipal = total(earlier, (row) => row.principal);
    const earlierInterest = total(earlier, (row) => row.interest);
    const next = rows.find((row) => !done(row)) ?? null;
    const current = next ?? rows.at(-1);
    return {
      id: loan.id,
      vehicleId: loan.vehicleId,
      lender: loan.lender,
      accountNumber: loan.accountNumber,
      principal: money(loan.principal),
      annualRate: money(current?.annualRate ?? loan.annualRate),
      tenureMonths: loan.tenureMonths,
      firstEmiDate: day(loan.firstEmiDate),
      method: loan.method,
      processingFee: loan.processingFee ? money(loan.processingFee) : null,
      emi: money(next?.scheduled ?? rows[0]?.scheduled ?? ZERO),
      outstanding: money(outstandingNow(plan, today)),
      paid: {
        principal: money(paid.principal),
        interest: money(paid.interest),
        charges: money(paid.charges),
        emis: [...acted.values()].filter((item) => item.expenseId).length,
      },
      beforeTracking: {
        emis: earlier.length,
        principal: money(earlierPrincipal),
        interest: money(earlierInterest),
      },
      repaid: {
        emis: earlier.length + [...acted.values()].filter((item) => item.expenseId).length,
        principal: money(earlierPrincipal.plus(paid.principal)),
        interest: money(earlierInterest.plus(paid.interest)),
        total: money(
          earlierPrincipal.plus(earlierInterest).plus(total(payments, (item) => item.amount)),
        ),
      },
      emisTotal: rows.length,
      emisLeft: rows.filter((row) => !done(row)).length,
      endDate: rows.at(-1)?.date ?? day(loan.firstEmiDate),
      totalInterest: money(total(rows, (row) => row.interest)),
      next: next && {
        date: next.date,
        amount: money(next.emi),
        principal: money(next.principal),
        interest: money(next.interest),
      },
      recurringId: loan.recurring?.id ?? null,
      rateChanges: [...loan.rateChanges]
        .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())
        .map((change) => ({
          id: change.id,
          effectiveFrom: day(change.effectiveFrom),
          annualRate: money(change.annualRate),
          keepEmi: change.keepEmi,
        })),
      prepaymentEffect: loan.prepaymentEffect,
      extraMonthly: loan.extraMonthly && money(loan.extraMonthly),
      extraFrom: loan.extraFrom && day(loan.extraFrom),
      status: next ? LoanStatus.ACTIVE : LoanStatus.CLOSED,
      statements: [...loan.statements]
        .sort((a, b) => a.date.getTime() - b.date.getTime())
        .map((statement) => {
          const date = day(statement.date);
          const calculated = balanceOn(
            { ...terms, statements: terms.statements?.filter((item) => item.date < date) },
            date,
          );
          return {
            id: statement.id,
            date,
            outstanding: money(statement.outstanding),
            emi: statement.emi && money(statement.emi),
            calculated: money(calculated),
            difference: money(statement.outstanding.minus(calculated)),
          };
        }),
      createdById: loan.createdById,
      updatedById: loan.updatedById,
      createdAt: loan.createdAt.toISOString(),
      updatedAt: loan.updatedAt.toISOString(),
    };
  }

  private async owned(userId: string, id: string, db: Db) {
    const loan = await db.vehicleLoan.findFirst({
      where: { id, userId },
      include: { rateChanges: true, recurring: true },
    });
    if (!loan) throw new NotFoundException(NOT_FOUND);
    return loan;
  }

  /** Locks the vehicle; an archived one is read-only. */
  private async activeVehicle(userId: string, vehicleId: string, tx: Prisma.TransactionClient) {
    const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
    if (vehicle.archivedAt) {
      throw new ConflictException(
        `${vehicle.make} ${vehicle.model} is archived. Restore it to change its expenses.`,
      );
    }
  }

  private async financeCategory(db: Db, key: string) {
    const rows = await db.expenseCategory.findMany({
      where: { userId: null, key: { in: [FINANCE_KEY, key] } },
      select: { id: true, key: true },
    });
    const idOf = (wanted: string) => rows.find((row) => row.key === wanted)?.id;
    const categoryId = idOf(FINANCE_KEY);
    if (!categoryId) throw new Error("The Finance categories are missing: run the seed");
    return { categoryId, subcategoryId: idOf(key) ?? null };
  }
}

const total = <T>(items: T[], of: (item: T) => Prisma.Decimal) =>
  items.reduce((sum, item) => sum.plus(of(item)), ZERO);

/** EMIs due before the loan was added here, with no record: paid outside AutoMate. */
const beforeTracking = ({ rows, acted, trackedFrom }: LoanPlan) =>
  rows.filter((row) => row.date < trackedFrom && !acted.get(row.date));

/** After the last EMI due by today or paid early. */
function outstandingNow({ rows, acted }: LoanPlan, today: string) {
  const past = rows.filter((row) => row.date <= today || acted.get(row.date)?.expenseId);
  return past.at(-1)?.closingBalance ?? rows[0]?.openingBalance ?? ZERO;
}

function loanData(values: CreateVehicleLoanValues, today: string) {
  const extra = Number(values.extraMonthly ?? 0) > 0;
  return {
    vehicleId: values.vehicleId,
    lender: values.lender,
    accountNumber: values.accountNumber ?? null,
    principal: values.principal,
    annualRate: values.annualRate,
    tenureMonths: values.tenureMonths,
    firstEmiDate: toDbDate(values.firstEmiDate),
    method: values.method,
    processingFee: values.processingFee ?? null,
    prepaymentEffect: values.prepaymentEffect,
    extraMonthly: extra ? values.extraMonthly : null,
    extraFrom: extra ? toDbDate(values.extraFrom ?? today) : null,
  };
}

/**
 * The EMI schedule follows the loan: each due date and its amount come from the amortisation;
 * the schedule's own amount is the first EMI, for display.
 */
function scheduleData(values: CreateVehicleLoanValues) {
  const [first] = amortise({
    principal: new Prisma.Decimal(values.principal),
    annualRate: new Prisma.Decimal(values.annualRate),
    tenureMonths: values.tenureMonths,
    firstEmiDate: values.firstEmiDate,
    method: values.method,
    rateChanges: [],
    prepayments: [],
  });
  return {
    title: `${values.lender} EMI`,
    amount: first!.emi,
    startDate: toDbDate(values.firstEmiDate),
    paymentMethod: values.paymentMethod ?? null,
    reminderDays: values.reminderDays,
  };
}

function toInput(
  loan: Prisma.VehicleLoanGetPayload<object>,
  schedule: { paymentMethod: string | null; reminderDays: number } | null,
) {
  return {
    paymentMethod: schedule?.paymentMethod ?? null,
    reminderDays: schedule?.reminderDays ?? 3,
    vehicleId: loan.vehicleId,
    lender: loan.lender,
    accountNumber: loan.accountNumber,
    principal: loan.principal.toFixed(2),
    annualRate: loan.annualRate.toFixed(2),
    tenureMonths: loan.tenureMonths,
    firstEmiDate: day(loan.firstEmiDate),
    method: loan.method,
    processingFee: loan.processingFee?.toFixed(2) ?? null,
    prepaymentEffect: loan.prepaymentEffect,
    extraMonthly: loan.extraMonthly?.toFixed(2) ?? null,
    extraFrom: loan.extraFrom && day(loan.extraFrom),
  };
}
