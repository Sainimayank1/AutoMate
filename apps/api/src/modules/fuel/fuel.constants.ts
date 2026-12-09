import {
  FuelType,
  MileageStatus,
  PaymentMethod,
  StationConfidence,
  StationSource,
} from "@automate/shared";
import type { ApiResponseSchemaHost } from "@nestjs/swagger";

type Schema = ApiResponseSchemaHost["schema"];

const decimal = (example: string, nullable = false): Schema => ({
  type: "string",
  nullable,
  example,
});
const text = (example?: string): Schema => ({ type: "string", nullable: true, example });
const point: Schema = {
  type: "object",
  nullable: true,
  properties: { date: { type: "string", format: "date-time" }, mileage: decimal("17.40") },
};

/** OpenAPI shape of `FuelEntry` (@automate/shared). */
export const FUEL_ENTRY_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    filledAt: { type: "string", format: "date-time" },
    odometerKm: { type: "integer", example: 8412 },
    fuelType: { type: "string", enum: Object.values(FuelType) },
    quantity: decimal("32.400"),
    pricePerUnit: decimal("104.320"),
    totalAmount: decimal("3380.00"),
    isFullTank: { type: "boolean" },
    missedPrevious: { type: "boolean" },
    stationName: text("IndianOil COCO, Sector 29"),
    latitude: { type: "number", nullable: true, example: 28.4595 },
    longitude: { type: "number", nullable: true, example: 77.0726 },
    location: text("IndianOil COCO, Sector 29, Gurugram, Haryana"),
    locationAccuracyM: { type: "integer", nullable: true, example: 12 },
    locationCapturedAt: { type: "string", format: "date-time", nullable: true },
    stationId: { type: "string", format: "uuid", nullable: true },
    paymentMethod: { type: "string", nullable: true, enum: Object.values(PaymentMethod) },
    notes: text(),
    distanceKm: { type: "integer", nullable: true, example: 548 },
    mileage: decimal("17.40", true),
    mileageStatus: { type: "string", enum: Object.values(MileageStatus) },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

/** OpenAPI shape of `FuelLocation` (@automate/shared). */
export const FUEL_LOCATION_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    filledAt: { type: "string", format: "date-time" },
    latitude: { type: "number", example: 28.4595 },
    longitude: { type: "number", example: 77.0726 },
    location: text("IndianOil COCO, Sector 29, Gurugram, Haryana"),
    locationCapturedAt: { type: "string", format: "date-time", nullable: true },
    stationId: { type: "string", format: "uuid", nullable: true },
    stationName: text("IndianOil COCO, Sector 29"),
    fuelType: { type: "string", enum: Object.values(FuelType) },
    quantity: decimal("32.400"),
    totalAmount: decimal("3380.00"),
    odometerKm: { type: "integer", example: 8412 },
  },
};

/** OpenAPI shape of `StationCandidates` (@automate/shared). */
export const STATION_CANDIDATES_SCHEMA: Schema = {
  type: "object",
  properties: {
    candidates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          stationId: { type: "string", format: "uuid", nullable: true },
          source: { type: "string", enum: Object.values(StationSource) },
          sourceId: text("node/123456789"),
          name: { type: "string", example: "IndianOil COCO Sector 29" },
          address: text("Sector 29, Gurugram"),
          latitude: { type: "number", example: 28.4672 },
          longitude: { type: "number", example: 77.0647 },
          distanceM: { type: "integer", example: 40 },
          confidence: { type: "string", enum: Object.values(StationConfidence) },
        },
      },
    },
    openStreetMap: { type: "boolean" },
  },
};

const quantity: Schema = {
  type: "object",
  properties: {
    unit: { type: "string", enum: ["L", "kg", "kWh"] },
    visits: { type: "integer", example: 14 },
    total: decimal("432.800"),
    average: decimal("30.914"),
  },
};

/** OpenAPI shape of `FuelStationDetails` (@automate/shared). */
const stationFields = {
  id: { type: "string", format: "uuid" },
  source: { type: "string", enum: Object.values(StationSource) },
  sourceId: text("node/123456789"),
  name: { type: "string", example: "IndianOil COCO Sector 29" },
  address: text("Sector 29, Gurugram"),
  latitude: { type: "number", example: 28.4672 },
  longitude: { type: "number", example: 77.0647 },
} satisfies Schema["properties"];
const share = { type: "number", example: 38.5, nullable: true } satisfies Schema;

export const FUEL_STATION_DETAILS_SCHEMA: Schema = {
  type: "object",
  properties: {
    ...stationFields,
    share,
    months: {
      type: "array",
      items: {
        type: "object",
        properties: {
          month: { type: "string", example: "2026-11" },
          visits: { type: "integer", example: 3 },
          totalAmount: decimal("9450.00"),
        },
      },
    },
    mileage: {
      type: "array",
      items: {
        type: "object",
        properties: {
          vehicleId: { type: "string", format: "uuid" },
          fuelType: { type: "string", enum: Object.values(FuelType) },
          fullTanks: { type: "integer", example: 6 },
          observations: { type: "integer", example: 4 },
          mileage: decimal("16.42", true),
          overall: {
            type: "object",
            nullable: true,
            properties: {
              mileage: decimal("16.10"),
              observations: { type: "integer", example: 21 },
            },
          },
        },
      },
    },
    stats: {
      type: "object",
      properties: {
        visits: { type: "integer", example: 14 },
        totalAmount: decimal("45230.50"),
        averageAmount: decimal("3230.75", true),
        quantities: { type: "array", items: quantity },
        firstVisit: { type: "string", format: "date-time", nullable: true },
        lastVisit: { type: "string", format: "date-time", nullable: true },
        vehicles: {
          type: "array",
          items: {
            type: "object",
            properties: {
              vehicleId: { type: "string", format: "uuid" },
              visits: { type: "integer", example: 11 },
              totalAmount: decimal("35210.40"),
              lastVisit: { type: "string", format: "date-time" },
            },
          },
        },
      },
    },
  },
};

/** OpenAPI shape of `StationFillUp` (@automate/shared). */
export const STATION_FILL_UP_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    filledAt: { type: "string", format: "date-time" },
    fuelType: { type: "string", enum: Object.values(FuelType) },
    quantity: decimal("32.400"),
    pricePerUnit: decimal("104.320"),
    totalAmount: decimal("3380.00"),
    odometerKm: { type: "integer", example: 8412 },
    located: { type: "boolean" },
    locationCapturedAt: { type: "string", format: "date-time", nullable: true },
    stationId: { type: "string", format: "uuid", nullable: true },
    observation: {
      type: "object",
      nullable: true,
      properties: {
        mileage: decimal("16.42"),
        distanceKm: { type: "integer", example: 512 },
      },
    },
  },
};

/** OpenAPI shape of `StationRanking` (@automate/shared). */
export const STATION_RANKING_SCHEMA: Schema = {
  type: "object",
  properties: {
    ...stationFields,
    share,
    stats: FUEL_STATION_DETAILS_SCHEMA.properties!.stats!,
  },
};

/** OpenAPI shape of `StationsSummary` (@automate/shared). */
export const STATIONS_SUMMARY_SCHEMA: Schema = {
  type: "object",
  properties: {
    stations: { type: "integer", example: 5 },
    visits: { type: "integer", example: 31 },
    totalAmount: decimal("98450.00"),
    share,
    quantities: { type: "array", items: quantity },
    fillUps: {
      type: "object",
      properties: {
        total: { type: "integer", example: 48 },
        totalAmount: decimal("152300.00"),
        locatedUnlinked: { type: "integer", example: 9 },
        unlocated: { type: "integer", example: 8 },
      },
    },
  },
};

/** OpenAPI shape of `FuelSummary` (@automate/shared). */
export const FUEL_SUMMARY_SCHEMA: Schema = {
  type: "object",
  properties: {
    fuelType: { type: "string", enum: Object.values(FuelType) },
    fillCount: { type: "integer", example: 14 },
    totalSpend: decimal("45230.50"),
    totalQuantity: decimal("432.800"),
    averagePrice: decimal("104.40", true),
    averageMileage: decimal("16.80", true),
    mileageSequences: { type: "integer", example: 9 },
    lastMileage: point,
    bestMileage: point,
    worstMileage: point,
    costPerKm: decimal("6.25", true),
    thisMonth: {
      type: "object",
      properties: {
        spend: decimal("7120.00"),
        fillCount: { type: "integer", example: 2 },
        quantity: decimal("68.200"),
      },
    },
    trend: { type: "array", items: point },
  },
};
