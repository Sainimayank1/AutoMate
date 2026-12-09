import {
  addMonths,
  type BackupFuelStation,
  distanceM,
  FUEL_UNIT,
  type FuelFilters,
  type FuelLocationQuery,
  type FuelStation,
  type FuelStationDetails,
  type FuelStationLinkValues,
  type FuelType,
  MIN_MILEAGE_OBSERVATIONS,
  pageMeta,
  rateCandidates,
  STATION_SEARCH_RADIUS_M,
  type StationCandidate,
  type StationCandidates,
  type StationCandidatesQuery,
  type StationFillUp,
  type StationListQuery,
  type StationMileage,
  type StationMonth,
  type StationQuantity,
  type StationRanking,
  StationSource,
  type StationsSummary,
  type StationStats,
  todayIn,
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

import { computeMileage, type FuelFill, type Sequence } from "./fuel.calculations";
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

  /** Your stations ranked by `sort`, with their figures and share of the fuel spend (filtered). */
  async list(
    userId: string,
    { page, pageSize, sort, ...filters }: StationListQuery,
  ): Promise<Paginated<StationRanking>> {
    const { where } = await this.scope(userId, filters);
    const [groups, spend] = await Promise.all([this.groups(where), this.spend(where)]);
    const unit = filters.fuelType ? FUEL_UNIT[filters.fuelType] : "L";
    const ranked = Paginated.of(rankStations(groups, sort, unit), { page, pageSize });
    const rows = await this.prisma.fuelStation.findMany({
      where: { userId, id: { in: ranked.items.map(({ stationId }) => stationId) } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return new Paginated(
      ranked.items.map(({ stationId, stats }) => ({
        ...toStation(byId.get(stationId)!),
        stats,
        share: shareOf(stats.totalAmount, spend.totalAmount),
      })),
      ranked.meta,
    );
  }

  /** Your stations together, and how many of the fill-ups (filtered) have a station or a location. */
  async summary(userId: string, filters: FuelFilters): Promise<StationsSummary> {
    const { where } = await this.scope(userId, filters);
    const [groups, spend, locatedUnlinked] = await Promise.all([
      this.groups(where),
      this.spend(where),
      this.prisma.fuelEntry.count({
        where: { ...where, stationId: null, latitude: { not: null } },
      }),
    ]);
    const stats = stationStats(groups);
    return {
      stations: new Set(groups.map((group) => group.stationId)).size,
      visits: stats.visits,
      totalAmount: stats.totalAmount,
      share: shareOf(stats.totalAmount, spend.totalAmount),
      quantities: stats.quantities,
      fillUps: {
        total: spend.count,
        totalAmount: spend.totalAmount.toFixed(2),
        locatedUnlinked,
        unlocated: spend.count - stats.visits - locatedUnlinked,
      },
    };
  }

  /**
   * A station of the user's, with figures from the saved fill-ups linked to it (filtered): totals,
   * share of the fuel spend, months and the mileage observed after full tanks filled there.
   */
  async details(userId: string, id: string, filters: FuelFilters): Promise<FuelStationDetails> {
    const station = await this.owned(userId, id);
    const { where, timeZone } = await this.scope(userId, filters);
    const here = { ...where, stationId: id };
    const [groups, spend, visits] = await Promise.all([
      this.groups(here),
      this.spend(where),
      this.prisma.fuelEntry.findMany({
        where: here,
        select: { id: true, filledAt: true, totalAmount: true },
      }),
    ]);
    const stats = stationStats(groups);
    const inScope = new Set(visits.map((visit) => visit.id));
    return {
      ...toStation(station),
      stats,
      share: shareOf(stats.totalAmount, spend.totalAmount),
      months: stationMonths(visits, timeZone),
      mileage: stationMileage(
        await this.histories(
          userId,
          stats.vehicles.map((use) => use.vehicleId),
        ),
        id,
        (fill) => inScope.has(fill.id),
      ),
    };
  }

  /**
   * The station's fill-ups, newest first, a page at a time (filtered), each with the mileage
   * observed after it when that counts for the station. No coordinates.
   */
  async fillUps(
    userId: string,
    id: string,
    { page, pageSize, ...filters }: FuelLocationQuery,
  ): Promise<Paginated<StationFillUp>> {
    await this.owned(userId, id);
    const { where } = await this.scope(userId, filters);
    const here = { ...where, stationId: id };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.fuelEntry.findMany({
        where: here,
        orderBy: [{ filledAt: "desc" }, { id: "desc" }],
        ...pageArgs({ page, pageSize }),
      }),
      this.prisma.fuelEntry.count({ where: here }),
    ]);
    const histories = await this.histories(userId, [...new Set(rows.map((row) => row.vehicleId))]);
    const observed = new Map(
      [...histories.values()]
        .flatMap((history) => stationSequences(history, id))
        .map((sequence) => [sequence.openedBy.id, sequence]),
    );
    return new Paginated(
      rows.map((row) => toStationFillUp(row, observed.get(row.id))),
      pageMeta({ page, pageSize }, total),
    );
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

    // Every station has a fill-up (the database drops one with its last link).
    // shortcut: measures every station; filter by a bounding box in SQL if users keep hundreds.
    const saved = await this.prisma.fuelStation.findMany({ where: { userId } });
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

  /** The user's fill-ups after the filters; a named vehicle must be the user's. */
  private async scope(userId: string, filters: FuelFilters) {
    if (filters.vehicleId) await this.vehicles.findOwned(userId, filters.vehicleId);
    const { timeZone } = await this.regional.of(userId);
    return { where: fuelEntryWhere(userId, filters, timeZone), timeZone };
  }

  /** Linked fill-ups totalled per station, vehicle and fuel (one row each). */
  private async groups(where: Prisma.FuelEntryWhereInput): Promise<StationGroup[]> {
    const groups = await this.prisma.fuelEntry.groupBy({
      by: ["stationId", "vehicleId", "fuelType"],
      where: { stationId: { not: null }, ...where },
      _count: { _all: true },
      _sum: { quantity: true, totalAmount: true },
      _min: { filledAt: true },
      _max: { filledAt: true },
    });
    return groups.map((group) => ({
      stationId: group.stationId!,
      vehicleId: group.vehicleId,
      fuelType: group.fuelType,
      visits: group._count._all,
      quantity: group._sum.quantity!,
      totalAmount: group._sum.totalAmount!,
      first: group._min.filledAt!,
      last: group._max.filledAt!,
    }));
  }

  /** Every fill-up the filters cover, station or not: the denominator of a share. */
  private async spend(where: Prisma.FuelEntryWhereInput) {
    const { _count, _sum } = await this.prisma.fuelEntry.aggregate({
      where,
      _count: { _all: true },
      _sum: { totalAmount: true },
    });
    return { count: _count._all, totalAmount: _sum.totalAmount ?? new Prisma.Decimal(0) };
  }

  /** Each vehicle's whole fuel history, as the mileage engine reads it. */
  private async histories(userId: string, vehicleIds: string[]) {
    // shortcut: whole histories, as the Fuel page loads them; store sequences if histories reach tens of thousands.
    const rows = vehicleIds.length
      ? await this.prisma.fuelEntry.findMany({
          where: { userId, vehicleId: { in: vehicleIds } },
          select: {
            id: true,
            vehicleId: true,
            stationId: true,
            filledAt: true,
            odometerKm: true,
            fuelType: true,
            quantity: true,
            totalAmount: true,
            isFullTank: true,
            missedPrevious: true,
          },
        })
      : [];
    return groupBy(rows, (row) => row.vehicleId);
  }
}

/** One vehicle's fill-ups of one fuel at a station, as the database totals them. */
export interface StationGroup {
  stationId: string;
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

/**
 * Stations ranked: most visits, most spend, most fuel in `unit` or the latest visit first; ties go
 * to visits, then spend, then the latest visit, then the id (a stable order for paging).
 */
export function rankStations(
  groups: StationGroup[],
  sort: StationListQuery["sort"],
  unit: StationQuantity["unit"],
): { stationId: string; stats: StationStats }[] {
  const stations = [...groupBy(groups, (group) => group.stationId)].map(([stationId, rows]) => ({
    stationId,
    stats: stationStats(rows),
  }));
  type Ranked = (typeof stations)[number];
  const amount = ({ stats }: Ranked) => new Prisma.Decimal(stats.totalAmount);
  const fuel = ({ stats }: Ranked) =>
    new Prisma.Decimal(stats.quantities.find((row) => row.unit === unit)?.total ?? 0);
  const visits = (a: Ranked, b: Ranked) => b.stats.visits - a.stats.visits;
  const spend = (a: Ranked, b: Ranked) => amount(b).comparedTo(amount(a));
  const quantity = (a: Ranked, b: Ranked) => fuel(b).comparedTo(fuel(a));
  const recent = (a: Ranked, b: Ranked) => b.stats.lastVisit!.localeCompare(a.stats.lastVisit!);
  // A plain choice, not a lookup by the client's `sort` (CodeQL: unvalidated dynamic method call).
  const first =
    sort === "spend" ? spend : sort === "quantity" ? quantity : sort === "recent" ? recent : visits;
  return stations.sort(
    (a, b) =>
      first(a, b) ||
      visits(a, b) ||
      spend(a, b) ||
      recent(a, b) ||
      a.stationId.localeCompare(b.stationId),
  );
}

/** Spend per month in the account's time zone, from the first visit's month to the last's. */
export function stationMonths(
  visits: { filledAt: Date; totalAmount: Prisma.Decimal }[],
  timeZone: string,
): StationMonth[] {
  const byMonth = groupBy(visits, (visit) => todayIn(timeZone, visit.filledAt).slice(0, 7));
  const keys = [...byMonth.keys()].sort();
  const months: StationMonth[] = [];
  for (let month = keys[0]; month && month <= keys.at(-1)!;) {
    const rows = byMonth.get(month) ?? [];
    months.push({
      month,
      visits: rows.length,
      totalAmount: sumOf(rows.map((row) => row.totalAmount)).toFixed(2),
    });
    month = addMonths(`${month}-01`, 1).slice(0, 7);
  }
  return months;
}

/** A fill-up as the station's mileage reads it. */
export type StationFill = FuelFill & { vehicleId: string; stationId: string | null };

/**
 * One vehicle's full-tank sequences that count for a station: the full tank that opened it, and
 * every top-up before the next full tank, were bought there. The fuel burnt over that distance is
 * what was bought there; the closing fill-up only measures it, wherever it was.
 */
export function stationSequences(history: StationFill[], stationId: string) {
  return computeMileage(history).sequences.filter((sequence) => countsFor(sequence, stationId));
}

const countsFor = (sequence: Sequence<StationFill>, stationId: string) =>
  sequence.openedBy.stationId === stationId &&
  sequence.partials.every((fill) => fill.stationId === stationId);

/**
 * Per vehicle and fuel, the mileage observed after full tanks filled at the station (those
 * `inScope`, i.e. after the filters), against the vehicle's own over all its full tanks. No figure
 * below `MIN_MILEAGE_OBSERVATIONS`.
 */
export function stationMileage(
  histories: Map<string, StationFill[]>,
  stationId: string,
  inScope: (fill: StationFill) => boolean,
): StationMileage[] {
  const rows: StationMileage[] = [];
  for (const [vehicleId, history] of histories) {
    const all = computeMileage(history).sequences;
    const fullTanks = history.filter(
      (fill) => fill.isFullTank && fill.stationId === stationId && inScope(fill),
    );
    for (const [fuelType, tanks] of groupBy(fullTanks, (fill) => fill.fuelType)) {
      const ofFuel = all.filter((sequence) => sequence.closedBy.fuelType === fuelType);
      const here = ofFuel.filter(
        (sequence) => countsFor(sequence, stationId) && inScope(sequence.openedBy),
      );
      rows.push({
        vehicleId,
        fuelType,
        fullTanks: tanks.length,
        observations: here.length,
        mileage: here.length >= MIN_MILEAGE_OBSERVATIONS ? mileageOver(here) : null,
        overall: ofFuel.length
          ? { mileage: mileageOver(ofFuel), observations: ofFuel.length }
          : null,
      });
    }
  }
  return rows.sort((a, b) => b.observations - a.observations || b.fullTanks - a.fullTanks);
}

/** km ÷ fuel over the sequences together (longer drives weigh more), as the Fuel page does. */
const mileageOver = (sequences: Sequence[]) =>
  new Prisma.Decimal(sequences.reduce((km, sequence) => km + sequence.distanceKm, 0))
    .div(sumOf(sequences.map((sequence) => sequence.quantity)))
    .toFixed(2);

/** Percent (1 decimal) of `whole`; null when `whole` is nothing. */
const shareOf = (part: string, whole: Prisma.Decimal) =>
  whole.gt(0) ? new Prisma.Decimal(part).div(whole).times(100).toDecimalPlaces(1).toNumber() : null;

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

const toStationFillUp = (row: FuelEntryRow, observed?: Sequence): StationFillUp => ({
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
  observation: observed
    ? { mileage: observed.mileage.toFixed(2), distanceKm: observed.distanceKm }
    : null,
});

const toCandidateBase = (row: FuelStationRow) => ({
  source: row.source,
  sourceId: row.sourceId,
  name: row.name,
  address: row.address,
  ...point(row),
});
