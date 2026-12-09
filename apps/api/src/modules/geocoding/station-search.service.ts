import type { OsmStationValues } from "@automate/shared";
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

/** Overpass's JSON: only what we read. Nodes carry lat/lon; ways and relations a `center`. */
export type OverpassResponse = {
  elements?: {
    type?: string;
    id?: number;
    lat?: number;
    lon?: number;
    center?: { lat?: number; lon?: number };
    tags?: Partial<Record<string, string>>;
  }[];
};

const TIMEOUT_MS = 12_000;
const USER_AGENT = "AutoMate/0.1 (vehicle ownership app)";
export const STATION_SEARCH_UNAVAILABLE =
  "Couldn't search OpenStreetMap right now. Pick one of your stations or enter the name.";

/** Pumps with a usable position: name (or brand, or operator), short address, OSM id. */
export function toOsmStations(body: OverpassResponse): OsmStationValues[] {
  return (body.elements ?? []).flatMap((element) => {
    const latitude = element.lat ?? element.center?.lat;
    const longitude = element.lon ?? element.center?.lon;
    if (latitude === undefined || longitude === undefined || !element.type || !element.id) {
      return [];
    }
    const tags = element.tags ?? {};
    const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
    const area = tags["addr:suburb"] ?? tags["addr:neighbourhood"] ?? tags["addr:district"];
    const address = [...new Set([street, area, tags["addr:city"]].filter(Boolean))].join(", ");
    const name = (tags.name ?? tags.brand ?? tags.operator ?? "Fuel station").trim().slice(0, 80);
    return [
      {
        sourceId: `${element.type}/${element.id}`,
        name: name || "Fuel station",
        address: address.slice(0, 200) || null,
        latitude,
        longitude,
      },
    ];
  });
}

/**
 * OpenStreetMap fuel stations (`amenity=fuel`) around a point, through the configured Overpass
 * API (`STATION_SEARCH_URL`). Called only when the user asks. The point goes in the POST body and
 * is never logged. Failure → 503: an empty list would read as "no stations here".
 */
@Injectable()
export class StationSearchService {
  private readonly logger = new Logger(StationSearchService.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  async near(latitude: number, longitude: number, radiusM: number): Promise<OsmStationValues[]> {
    const query = `[out:json][timeout:10];nwr["amenity"="fuel"](around:${radiusM},${latitude},${longitude});out center tags;`;
    try {
      const response = await fetch(this.config.get("STATION_SEARCH_URL", { infer: true }), {
        method: "POST",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return toOsmStations((await response.json()) as OverpassResponse);
      this.logger.warn(`Station search failed with HTTP ${response.status}`);
    } catch (error) {
      this.logger.warn(`Station search failed: ${(error as Error).name}`);
    }
    throw new ServiceUnavailableException(STATION_SEARCH_UNAVAILABLE);
  }
}
