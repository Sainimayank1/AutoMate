import {
  type BackupFuelStation,
  distanceM,
  FUEL_UNIT,
  type FuelFilters,
  type FuelLocationQuery,
  type FuelStation,
  type FuelStationDetails,
  type FuelStationLinkValues,
  type FuelType,
  pageMeta,
  rateCandidates,
  STATION_SEARCH_RADIUS_M,
  type StationCandidate,
  type StationCandidates,
  type StationCandidatesQuery,
  type StationFillUp,
  type StationQuantity,
  StationSource,
  type StationStats,
} from "@automate/shared";
import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";

import { decimalText } from "@/common/decimal";
import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import {
  type FuelEntry as FuelEntryRow,
  type FuelStation as FuelStationRow,
  Prisma,
} from "@/generated/prisma/client";
import { LinkedExpensesService } from "@/modules/expenses/linked-expenses.service";
import { StationSearchService } from "@/modules/geocoding/station-search.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { fuelEntryWhere } from "./fuel.mapper";
import { toFuelExpense } from "./fuel-expense";

/** The user's own stations with the same name this close together are one pump. */
const SAME_PUMP_M = 150;
const CANDIDATES_MAX = 20;
const NOT_FOUND = "Station not found";
export const NO_LOCATION =
  "This fill-up has no recorded location. Type the station's name in the fill-up instead.";

const point = (row: { latitude: Prisma.Decimal; longitude: Prisma.Decimal }) => ({
  latitude: row.latitude.toNumber(),
  longitude: row.longitude.toNumber(),
});

/**
 * Owns `fuel_stations`: each user's own petrol pumps (no shared station database). Suggests
 * candidates for a fill-up, finds or creates the station a user chose, and shows a station with
 * its figures. Linking itself is `FuelService.setStation` (it keeps the fill-up's name and expense
 * in step).
 */
@Injectable()
export class FuelStationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly search: StationSearchService,
    private readonly regional: RegionalService,
    private readonly expenses: LinkedExpensesService,
  ) {}

  /** A station of the user's, with figures from the saved fill-ups linked to it (filtered). */
  async details(userId: string, id: string, filters: FuelFilters): Promise<FuelStationDetails> {
    const station = await this.owned(userId, id);
    const groups = await this.prisma.fuelEntry.groupBy({
      by: ["vehicleId", "fuelType"],
      where: await this.linkedWhere(userId, id, filters),
      _count: { _all: true },
      _sum: { quantity: true, totalAmount: true },
      _min: { filledAt: true },
      _max: { filledAt: true },
    });
    return {
      ...toStation(station),
      stats: stationStats(
        groups.map((group) => ({
          vehicleId: group.vehicleId,
          fuelType: group.fuelType,
          visits: group._count._all,
          quantity: group._sum.quantity!,
          totalAmount: group._sum.totalAmount!,
          first: group._min.filledAt!,
          last: group._max.filledAt!,
        })),
      ),
    };
  }

  /** The station's fill-ups, newest first, a page at a time (filtered). No coordinates. */
  async fillUps(
    userId: string,
    id: string,
    { page, pageSize, ...filters }: FuelLocationQuery,
  ): Promise<Paginated<StationFillUp>> {
    await this.owned(userId, id);
    const where = await this.linkedWhere(userId, id, filters);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.fuelEntry.findMany({
        where,
        orderBy: [{ filledAt: "desc" }, { id: "desc" }],
        ...pageArgs({ page, pageSize }),
      }),
      this.prisma.fuelEntry.count({ where }),
    ]);
    return new Paginated(rows.map(toStationFillUp), pageMeta({ page, pageSize }, total));
  }

  /**
   * Renames the station. Every linked fill-up and its expense take the new name, archived
   * vehicles' too: the name only mirrors the station.
   */
  async rename(userId: string, id: string, name: string): Promise<FuelStationDetails> {
    const text = await this.regional.text(userId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.fuelStation.updateMany({ where: { id, userId }, data: { name } });
      if (count === 0) throw new NotFoundException(NOT_FOUND);
      await tx.fuelEntry.updateMany({
        where: { userId, stationId: id },
        data: { stationName: name },
      });
      // shortcut: one expense write per linked fill-up; batch it if stations reach thousands.
      for (const row of await tx.fuelEntry.findMany({ where: { userId, stationId: id } })) {
        await this.expenses.sync(tx, toFuelExpense(row, text));
      }
    });
    return this.details(userId, id, {});
  }

  /**
   * Your stations near where the fill-up was logged, plus OpenStreetMap's when asked (an explicit
   * tap: the position goes to the provider). Nearest first, each rated; nothing is linked.
   */
  async candidates(
    userId: string,
    vehicleId: string,
    fillId: string,
    { openStreetMap }: StationCandidatesQuery,
  ): Promise<StationCandidates> {
    await this.vehicles.findOwned(userId, vehicleId);
    const fill = await this.prisma.fuelEntry.findFirst({
      where: { id: fillId, userId, vehicleId },
    });
    if (!fill) throw new NotFoundException("Fuel entry not found");
    if (!fill.latitude || !fill.longitude) throw new ConflictException(NO_LOCATION);
    const at = point({ latitude: fill.latitude, longitude: fill.longitude });

    // Only stations still linked to a fill-up: one every fill-up was corrected away from isn't
    // suggested (a search still finds it, and choosing it reuses the row).
    // shortcut: measures every such station; filter by a bounding box in SQL if users keep hundreds.
    const saved = await this.prisma.fuelStation.findMany({
      where: { userId, fillUps: { some: {} } },
    });
    const fromSaved = (row: FuelStationRow): StationCandidate => ({
      ...toCandidateBase(row),
      stationId: row.id,
      distanceM: distanceM(at, point(row)),
      confidence: "POSSIBLE",
    });
    const byId = new Map(
      saved
        .map(fromSaved)
        .filter((candidate) => candidate.distanceM <= STATION_SEARCH_RADIUS_M)
        .map((candidate) => [candidate.stationId!, candidate]),
    );
    if (openStreetMap) {
      const bySource = new Map(saved.map((row) => [row.sourceId, row]));
      for (const station of await this.search.near(
        at.latitude,
        at.longitude,
        STATION_SEARCH_RADIUS_M,
      )) {
        const own = bySource.get(station.sourceId);
        const candidate: StationCandidate = own
          ? fromSaved(own)
          : {
              stationId: null,
              source: StationSource.OSM,
              sourceId: station.sourceId,
              name: station.name,
              address: station.address ?? null,
              latitude: station.latitude,
              longitude: station.longitude,
              distanceM: distanceM(at, station),
              confidence: "POSSIBLE",
            };
        byId.set(candidate.stationId ?? candidate.sourceId!, candidate);
      }
    }
    return {
      candidates: rateCandidates([...byId.values()], {
        filledAt: fill.filledAt.toISOString(),
        locationCapturedAt: fill.locationCapturedAt?.toISOString() ?? null,
        locationAccuracyM: fill.locationAccuracyM,
      }).slice(0, CANDIDATES_MAX),
      openStreetMap,
    };
  }

  /** The station the user chose for a fill-up, found or created as theirs (in `tx`). */
  async resolve(
    tx: Prisma.TransactionClient,
    userId: string,
    link: FuelStationLinkValues,
    fill: FuelEntryRow,
  ): Promise<FuelStationRow> {
    if (link.stationId) {
      const station = await tx.fuelStation.findFirst({ where: { id: link.stationId, userId } });
      if (!station) throw new NotFoundException("Station not found");
      return station;
    }
    if (link.openStreetMap) {
      return this.findOrCreate(tx, userId, { source: StationSource.OSM, ...link.openStreetMap });
    }
    // A named station stands where the fill-up was logged: the best position there is.
    if (!fill.latitude || !fill.longitude) throw new ConflictException(NO_LOCATION);
    return this.findOrCreate(tx, userId, {
      source: StationSource.USER,
      sourceId: null,
      name: link.name!,
      address: fill.location,
      ...point({ latitude: fill.latitude, longitude: fill.longitude }),
    });
  }

  /**
   * One row per pump per user: an OpenStreetMap pump by its id; the user's own by name (any case)
   * within 150 m. Different names, or the same name farther apart, stay separate stations.
   */
  async findOrCreate(
    tx: Prisma.TransactionClient,
    userId: string,
    { source, sourceId, name, address, latitude, longitude }: BackupFuelStation,
  ): Promise<FuelStationRow> {
    const values = { name, address: address ?? null, latitude, longitude };
    if (source === StationSource.OSM && sourceId) {
      return tx.fuelStation.upsert({
        where: { userId_source_sourceId: { userId, source, sourceId } },
        create: { userId, source, sourceId, ...values },
        update: {},
      });
    }
    const sameName = await tx.fuelStation.findMany({
      where: { userId, source: StationSource.USER, name: { equals: name, mode: "insensitive" } },
    });
    return (
      sameName.find((row) => distanceM(point(row), { latitude, longitude }) <= SAME_PUMP_M) ??
      tx.fuelStation.create({
        data: { userId, source: StationSource.USER, sourceId: null, ...values },
      })
    );
  }

  private async owned(userId: string, id: string): Promise<FuelStationRow> {
    const station = await this.prisma.fuelStation.findFirst({ where: { id, userId } });
    if (!station) throw new NotFoundException(NOT_FOUND);
    return station;
  }

  /** The station's fill-ups after the filters; a named vehicle must be the user's. */
  private async linkedWhere(
    userId: string,
    stationId: string,
    filters: FuelFilters,
  ): Promise<Prisma.FuelEntryWhereInput> {
    if (filters.vehicleId) await this.vehicles.findOwned(userId, filters.vehicleId);
    const { timeZone } = await this.regional.of(userId);
    return { ...fuelEntryWhere(userId, filters, timeZone), stationId };
  }
}

/** One vehicle's fill-ups of one fuel at a station, as the database totals them. */
export interface StationGroup {
  vehicleId: string;
  fuelType: FuelType;
  visits: number;
  quantity: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  first: Date;
  last: Date;
}

/**
 * A station's figures from its grouped fill-ups. Quantities stay per unit (litres, kg and kWh are
 * never added); vehicles are ordered by visits, then by the latest visit.
 */
export function stationStats(groups: StationGroup[]): StationStats {
  const visits = groups.reduce((count, group) => count + group.visits, 0);
  const totalAmount = sumOf(groups.map((group) => group.totalAmount));
  const byUnit = groupBy(groups, (group) => FUEL_UNIT[group.fuelType]);
  const byVehicle = groupBy(groups, (group) => group.vehicleId);
  const latest = (rows: StationGroup[]) =>
    new Date(Math.max(...rows.map((row) => row.last.getTime())));

  const quantities = [...byUnit].map(([unit, rows]): StationQuantity => {
    const count = rows.reduce((sum, row) => sum + row.visits, 0);
    const total = sumOf(rows.map((row) => row.quantity));
    return {
      unit,
      visits: count,
      total: total.toFixed(3),
      average: total.div(count).toFixed(3),
    };
  });
  const vehicles = [...byVehicle].map(([vehicleId, rows]) => ({
    vehicleId,
    visits: rows.reduce((sum, row) => sum + row.visits, 0),
    totalAmount: sumOf(rows.map((row) => row.totalAmount)).toFixed(2),
    lastVisit: latest(rows).toISOString(),
  }));
  return {
    visits,
    totalAmount: totalAmount.toFixed(2),
    averageAmount: visits ? totalAmount.div(visits).toFixed(2) : null,
    quantities: quantities.sort((a, b) => b.visits - a.visits),
    firstVisit: visits
      ? new Date(Math.min(...groups.map((group) => group.first.getTime()))).toISOString()
      : null,
    lastVisit: visits ? latest(groups).toISOString() : null,
    vehicles: vehicles.sort(
      (a, b) => b.visits - a.visits || b.lastVisit.localeCompare(a.lastVisit),
    ),
  };
}

const sumOf = (values: Prisma.Decimal[]) =>
  values.reduce((total, value) => total.plus(value), new Prisma.Decimal(0));

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
}

const toStation = (row: FuelStationRow): FuelStation => ({
  id: row.id,
  ...toCandidateBase(row),
});

const toStationFillUp = (row: FuelEntryRow): StationFillUp => ({
  id: row.id,
  vehicleId: row.vehicleId,
  filledAt: row.filledAt.toISOString(),
  fuelType: row.fuelType,
  quantity: row.quantity.toFixed(3),
  pricePerUnit: decimalText(row.pricePerUnit, 3),
  totalAmount: row.totalAmount.toFixed(2),
  odometerKm: row.odometerKm,
  located: row.latitude !== null && row.longitude !== null,
  locationCapturedAt: row.locationCapturedAt?.toISOString() ?? null,
  stationId: row.stationId,
});

const toCandidateBase = (row: FuelStationRow) => ({
  source: row.source,
  sourceId: row.sourceId,
  name: row.name,
  address: row.address,
  ...point(row),
});
