import { SetMetadata } from "@nestjs/common";
import type { ThrottlerOptions } from "@nestjs/throttler";

const SEARCHES_STATIONS = "searchesStations";

/** The handler can call the station provider (`STATION_SEARCH_URL`) when asked to. */
export const SearchesStations = () => SetMetadata(SEARCHES_STATIONS, true);

/**
 * Per client, only the requests that reach OpenStreetMap (`openStreetMap: true`): its public
 * Overpass instances are shared. Suggesting your own stations calls no provider, so it isn't
 * counted (identifying old fill-ups one after another stays quick).
 */
export const STATION_SEARCH_THROTTLER: ThrottlerOptions = {
  name: "stationSearch",
  ttl: 60_000,
  limit: 10,
  generateKey: (_context, tracker) => `stations:${tracker}`,
  skipIf: (context) => {
    if (!Reflect.getMetadata(SEARCHES_STATIONS, context.getHandler())) return true;
    const { body } = context.switchToHttp().getRequest<{ body?: { openStreetMap?: unknown } }>();
    return body?.openStreetMap !== true;
  },
};
