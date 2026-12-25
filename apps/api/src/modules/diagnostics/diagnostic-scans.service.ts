import {
  codesComplete,
  type CreateDiagnosticScanInput,
  type CreateDiagnosticScanValues,
  type DiagnosticCodeHistory,
  type DiagnosticScan,
  type DiagnosticScanDetail,
  type DiagnosticScanListQuery,
  DTC_KINDS,
  type EcuStatus,
  type FreezeFrame,
  pageMeta,
  type PaginationQuery,
  type ScanReading,
  type ScanStep,
  type ScanStepResult,
  todayIn,
  type UpdateDiagnosticScanValues,
} from "@automate/shared";
import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { alreadyCreated } from "@/common/sync/replays";
import { PrismaService } from "@/database/prisma.service";
import { Prisma, type Vehicle } from "@/generated/prisma/client";
import { ServiceRecordsService } from "@/modules/maintenance/service-records.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { codeHistory, compareScan, scanChanges, type TimelineScan } from "./diagnostic-history";

const NOT_FOUND = "Scan not found";
const INCLUDE = { codes: { select: { code: true, kind: true, ecu: true } } } as const;
type ScanRow = Prisma.DiagnosticScanGetPayload<{ include: typeof INCLUDE }>;

function assertActive(vehicle: Vehicle) {
  if (vehicle.archivedAt) {
    throw new ConflictException(
      `${vehicle.make} ${vehicle.model} is archived. Restore it to change its scans.`,
    );
  }
}

/**
 * Saved fault code scans (docs/architecture/diagnostics.md, phase 4). What the car reported is
 * kept as it was read; only the notes change. Comparisons and the code history come from the
 * vehicle's scans in order, and a code missing from one scan is "no longer reported", never fixed.
 */
@Injectable()
export class DiagnosticScansService {
  private readonly logger = new Logger(DiagnosticScansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly serviceRecords: ServiceRecordsService,
    private readonly regional: RegionalService,
  ) {}

  async list(
    userId: string,
    vehicleId: string,
    { code, ...page }: DiagnosticScanListQuery,
  ): Promise<Paginated<DiagnosticScan>> {
    await this.vehicles.findOwned(userId, vehicleId);
    const where: Prisma.DiagnosticScanWhereInput = {
      userId,
      vehicleId,
      ...(code && { codes: { some: { code } } }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.diagnosticScan.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ scannedAt: "desc" }, { id: "desc" }],
        ...pageArgs(page),
      }),
      this.prisma.diagnosticScan.count({ where }),
    ]);
    const timeline = await this.timeline(userId, vehicleId);
    return new Paginated(
      rows.map((row) => this.present(row, timeline)),
      pageMeta(page, total),
    );
  }

  async get(userId: string, vehicleId: string, id: string): Promise<DiagnosticScanDetail> {
    await this.vehicles.findOwned(userId, vehicleId);
    const row = await this.prisma.diagnosticScan.findFirst({
      where: { id, userId, vehicleId },
      include: INCLUDE,
    });
    if (!row) throw new NotFoundException(NOT_FOUND);
    const [timeline, repairs] = await Promise.all([
      this.timeline(userId, vehicleId),
      this.serviceRecords.faultCodeRepairs(userId, vehicleId),
    ]);
    return {
      ...this.present(row, timeline),
      comparison: compareScan(
        timeline,
        timeline.findIndex((scan) => scan.id === id),
        repairs,
      ),
    };
  }

  /** Every code the vehicle's scans reported, with when and how often. */
  async codes(
    userId: string,
    vehicleId: string,
    page: PaginationQuery,
  ): Promise<Paginated<DiagnosticCodeHistory>> {
    await this.vehicles.findOwned(userId, vehicleId);
    const [timeline, repairs] = await Promise.all([
      this.timeline(userId, vehicleId),
      this.serviceRecords.faultCodeRepairs(userId, vehicleId),
    ]);
    return Paginated.of(codeHistory(timeline, repairs), page);
  }

  /**
   * The latest saved scan, and the codes in it with a repair logged since (the dashboard's item);
   * null before the first scan.
   */
  async latest(
    userId: string,
    vehicleId: string,
  ): Promise<{ scan: DiagnosticScan; repaired: string[] } | null> {
    const row = await this.prisma.diagnosticScan.findFirst({
      where: { userId, vehicleId },
      include: INCLUDE,
      orderBy: [{ scannedAt: "desc" }, { id: "desc" }],
    });
    if (!row) return null;
    const [timeline, repairs] = await Promise.all([
      this.timeline(userId, vehicleId),
      this.serviceRecords.faultCodeRepairs(userId, vehicleId),
    ]);
    return {
      scan: this.present(row, timeline),
      // Reported by the latest scan, so a repair with no scan since came after it.
      repaired: codeHistory(timeline, repairs)
        .filter((item) => item.inLatestScan && item.repair?.scansSince === 0)
        .map((item) => item.code),
    };
  }

  async create(
    userId: string,
    vehicleId: string,
    input: CreateDiagnosticScanValues,
  ): Promise<DiagnosticScanDetail> {
    const id = await this.prisma.$transaction(async (tx) => {
      assertActive(await this.vehicles.lockOwned(userId, vehicleId, tx));
      // A retried save (same client id, same parent) returns the scan it already made.
      const replayed = await alreadyCreated(tx, userId, input.id, (clientId) =>
        tx.diagnosticScan.findFirst({
          where: { id: clientId, userId, vehicleId },
          select: { id: true },
        }),
      );
      if (replayed) return replayed;
      const { codes, statuses, freezeFrame, scannedAt, ...rest } = input;
      const row = await tx.diagnosticScan.create({
        data: {
          ...rest,
          userId,
          vehicleId,
          scannedAt: new Date(scannedAt),
          statuses,
          freezeFrame: freezeFrame ?? Prisma.DbNull,
          milOn: statuses.length > 0 ? statuses.some((status) => status.milOn) : null,
          confirmedCount:
            statuses.length > 0
              ? statuses.reduce((sum, status) => sum + status.confirmedCount, 0)
              : null,
          codes: { create: codes },
        },
        select: { id: true },
      });
      return row.id;
    });
    this.logger.log(`Diagnostic scan ${id} saved`);
    return this.get(userId, vehicleId, id);
  }

  async update(
    userId: string,
    vehicleId: string,
    id: string,
    { notes }: UpdateDiagnosticScanValues,
  ): Promise<DiagnosticScanDetail> {
    await this.prisma.$transaction(async (tx) => {
      assertActive(await this.vehicles.lockOwned(userId, vehicleId, tx));
      const { count } = await tx.diagnosticScan.updateMany({
        where: { id, userId, vehicleId },
        data: { notes: notes ?? null },
      });
      if (count === 0) throw new NotFoundException(NOT_FOUND);
    });
    return this.get(userId, vehicleId, id);
  }

  async remove(userId: string, vehicleId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      assertActive(await this.vehicles.lockOwned(userId, vehicleId, tx));
      const { count } = await tx.diagnosticScan.deleteMany({ where: { id, userId, vehicleId } });
      if (count === 0) throw new NotFoundException(NOT_FOUND);
    });
    this.logger.log(`Diagnostic scan ${id} deleted`);
  }

  /** A vehicle's scans as create input, oldest first, for the backup. */
  async backupRows(
    userId: string,
    vehicleId: string,
  ): Promise<Omit<CreateDiagnosticScanInput, "id">[]> {
    const rows = await this.prisma.diagnosticScan.findMany({
      where: { userId, vehicleId },
      include: INCLUDE,
      orderBy: [{ scannedAt: "asc" }, { id: "asc" }],
    });
    return rows.map((row) => {
      const scan = this.present(row, []);
      return {
        scannedAt: scan.scannedAt,
        transport: scan.transport,
        adapterName: scan.adapterName,
        adapterVersion: scan.adapterVersion,
        protocol: scan.protocol,
        ecus: scan.ecus,
        supportedPids: scan.supportedPids,
        steps: scan.steps,
        statuses: scan.statuses,
        codes: scan.codes,
        freezeFrame: scan.freezeFrame,
        counters: scan.counters,
        notes: scan.notes,
      };
    });
  }

  /**
   * The vehicle's scans, oldest first, as the comparisons need them.
   * shortcut: reads every scan's codes for each request; fine for hundreds of scans a vehicle,
   * window it if a vehicle ever holds thousands.
   */
  private async timeline(userId: string, vehicleId: string): Promise<TimelineScan[]> {
    const [rows, { timeZone }] = await Promise.all([
      this.prisma.diagnosticScan.findMany({
        where: { userId, vehicleId },
        select: {
          id: true,
          scannedAt: true,
          steps: true,
          codes: { select: { code: true, kind: true } },
        },
        orderBy: [{ scannedAt: "asc" }, { id: "asc" }],
      }),
      this.regional.of(userId),
    ]);
    return rows.map(({ steps, ...row }) => ({
      ...row,
      day: todayIn(timeZone, row.scannedAt),
      complete: codesComplete(steps as Record<ScanStep, ScanStepResult>),
    }));
  }

  private present(row: ScanRow, timeline: TimelineScan[]): DiagnosticScan {
    const steps = row.steps as Record<ScanStep, ScanStepResult>;
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      scannedAt: row.scannedAt.toISOString(),
      transport: row.transport,
      adapterName: row.adapterName,
      adapterVersion: row.adapterVersion,
      protocol: row.protocol,
      ecus: row.ecus,
      supportedPids: row.supportedPids,
      steps,
      status: Object.values(steps).some(({ state }) => state === "failed") ? "PARTIAL" : "COMPLETE",
      milOn: row.milOn,
      confirmedCount: row.confirmedCount,
      statuses: row.statuses as EcuStatus[],
      codes: row.codes.toSorted(
        (a, b) =>
          DTC_KINDS.indexOf(a.kind) - DTC_KINDS.indexOf(b.kind) ||
          a.code.localeCompare(b.code) ||
          a.ecu.localeCompare(b.ecu),
      ),
      freezeFrame: row.freezeFrame as FreezeFrame | null,
      counters: row.counters as ScanReading[],
      notes: row.notes,
      changes: scanChanges(
        timeline,
        timeline.findIndex((scan) => scan.id === row.id),
      ),
      createdById: row.createdById,
      updatedById: row.updatedById,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
