import type { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "@/config/env.validation";

import {
  STATION_SEARCH_UNAVAILABLE,
  StationSearchService,
  toOsmStations,
} from "./station-search.service";

describe("toOsmStations", () => {
  it("names each pump (or its brand), keeps its OSM id, position and short address", () => {
    expect(
      toOsmStations({
        elements: [
          {
            type: "node",
            id: 101,
            lat: 28.4672,
            lon: 77.0647,
            tags: {
              amenity: "fuel",
              name: "IndianOil COCO Sector 29",
              "addr:street": "Sector 29 Road",
              "addr:city": "Gurugram",
            },
          },
          { type: "way", id: 202, center: { lat: 28.4225, lon: 77.0473 }, tags: { brand: "HP" } },
          { type: "node", id: 303, lat: 28.45, lon: 77.1, tags: {} },
          { type: "node", id: 404, tags: { name: "No position" } },
        ],
      }),
    ).toEqual([
      {
        sourceId: "node/101",
        name: "IndianOil COCO Sector 29",
        address: "Sector 29 Road, Gurugram",
        latitude: 28.4672,
        longitude: 77.0647,
      },
      { sourceId: "way/202", name: "HP", address: null, latitude: 28.4225, longitude: 77.0473 },
      {
        sourceId: "node/303",
        name: "Fuel station",
        address: null,
        latitude: 28.45,
        longitude: 77.1,
      },
    ]);
    expect(toOsmStations({})).toEqual([]);
  });
});

describe("StationSearchService", () => {
  const service = new StationSearchService({
    get: () => "https://overpass.example.test/api/interpreter",
  } as unknown as ConfigService<Env, true>);

  afterEach(() => vi.unstubAllGlobals());

  it("asks for fuel stations around the point in the POST body, never the URL", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ elements: [] })));
    vi.stubGlobal("fetch", fetch);

    await expect(service.near(28.4672, 77.0647, 500)).resolves.toEqual([]);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://overpass.example.test/api/interpreter");
    expect(init.method).toBe("POST");
    expect((init.body as URLSearchParams).get("data")).toContain(
      'nwr["amenity"="fuel"](around:500,28.4672,77.0647)',
    );
    expect((init.headers as Record<string, string>)["User-Agent"]).toMatch(/^AutoMate/);
  });

  it("says the search is unavailable, not that there are no stations, when it fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));
    await expect(service.near(28.4672, 77.0647, 500)).rejects.toThrow(STATION_SEARCH_UNAVAILABLE);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("", "TimeoutError")));
    await expect(service.near(28.4672, 77.0647, 500)).rejects.toThrow(STATION_SEARCH_UNAVAILABLE);
  });
});
