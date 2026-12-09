import {
  type BackupFuelStation,
  distanceM,
  type FuelStationLinkValues,
  rateCandidates,
  STATION_SEARCH_RADIUS_M,
  type StationCandidate,
  type StationCandidates,
  type StationCandidatesQuery,
  StationSource,
} from "@automate/shared";
import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";

import { PrismaService } from "@/database/prisma.service";
import type {
  FuelEntry as FuelEntryRow,
  FuelStation as FuelStationRow,
  Prisma,
} from "@/generated/prisma/client";
import { StationSearchService } from "@/modules/geocoding/station-search.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";

/** The user's own stations with the same name this close together are one pump. */
const SAME_PUMP_M = 150;
const CANDIDATES_MAX = 20;
export const NO_LOCATION =
  "This fill-up has no recorded location. Type the station's name in the fill-up instead.";

const point = (row: { latitude: Prisma.Decimal; longitude: Prisma.Decimal }) => ({
  latitude: row.latitude.toNumber(),
  longitude: row.longitude.toNumber(),
});

/**
 * Owns `fuel_stations`: each user's own petrol pumps (no shared station database). Suggests
 * candidates for a fill-up and finds or creates the station a user chose. Linking itself is
 * `FuelService.setStation` (it keeps the fill-up's name and expense in step).
 */
@Injectable()
export class FuelStationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly search: StationSearchService,
  ) {}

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

    // shortcut: measures every station the user has; filter by a bounding box in SQL if users
    // keep hundreds.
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
}

const toCandidateBase = (row: FuelStationRow) => ({
  source: row.source,
  sourceId: row.sourceId,
  name: row.name,
  address: row.address,
  ...point(row),
});
