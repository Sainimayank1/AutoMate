# Fuel stations (part of Fuel, M3)

Where the user filled up: a map of fill-ups, then (later phases) the petrol pumps behind them, with visits, litres, spend and cautious mileage observations per station. It is part of the Fuel module (MODULES.md M3, "Fuel station history"): the **Stations** tab of `/fuel`, the Fuel API and the shared fuel schema. Fuel still owns fill-ups, mileage and their expenses.

## 1. Rules

- **A fill-up's location is not a station.** `fuel_entries.latitude` / `longitude` are where the device was when the add form opened (captured once, after the browser's permission prompt; `location` is the address looked up for them). They say nothing certain about which pump it was: GPS drifts and a fill-up may be logged later, elsewhere. The map shows them as "Fill-up", never as a confirmed station. A station is only ever attached by the user (phase 2), and the fill-up's own coordinates are never replaced by the station's.
- **Free services only** (maintainer decision, 09/12/2026): no paid map, tile, geocoding or place-search provider, and every feature works with no provider at all. Maps are Leaflet with the configurable raster tiles (`VITE_MAP_TILE_URL`, OpenStreetMap's own when unset, shared with Trips through `lib/map-tiles.ts`) and the MIT `leaflet.markercluster` plugin. "Open in Google Maps" is a plain link the user opens, not an API: no key, no cost.
- **Never asks for the position to show history.** The map only reads saved fill-ups; it never calls the browser's geolocation.
- **Fill-ups without a location** stay in the Overview history and every other figure; they are only missing from the map (the page says so). Nothing is invented for them.
- **Privacy:** `GET /fuel-locations` returns only the signed-in user's fill-ups (`userId` in every query, a named vehicle checked with `findOwned`, 404 for anyone else's), and only the columns the map shows (no notes, payment method or mileage). Coordinates are never logged.

## 2. API

| Endpoint              | Query                                                                                           | Returns                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /fuel-locations` | `vehicleId?`, `from?`, `to?` (days in the account's time zone), `fuelType?`, `page`, `pageSize` | Located fill-ups, newest first (`FuelLocation`: id, vehicle, time, coordinates, address, station name, fuel, quantity, amount, odometer). Filters run in the database before paging; `from` after `to` is a 400. |

`@@index([userId, filledAt])` on `fuel_entries` (migration `add_fuel_entries_user_index`) serves it. The web reads every page (`requestAllPages`, 100 at a time). **Shortcut:** fine for hundreds of located fill-ups; load by viewport (bounding-box query) when histories reach the thousands.

## 3. Web

- **Tabs:** `FuelHeader` puts "Overview" (`/fuel`, unchanged) and "Stations" (`/fuel/stations`) under the one Fuel header.
- **Stations tab** (`stations-route.tsx`, Stitch "Fuel — Stations — Desktop / Mobile"): filters in the URL (vehicle, the active one by default or "All vehicles"; from and to; fuel type from the vehicles in scope), then the map, lazy-loaded (`components/fuel-map.tsx`, its own chunk). States: loading skeleton, "No fill-up locations yet" (no date or fuel filter), "No fill-ups with a location match these filters" with "Clear filters", "Couldn't load the map" with retry, and "Add a vehicle first".
- **Map:** markers are managed by the cluster layer (not React), refitted when the records change; numbered clusters zoom in on click and spread at full zoom. Selecting a fill-up shows its details (station name or "Fill-up", date and time, quantity, amount, fuel, odometer, vehicle and plate, address, "Edit fill-up", "Open in Google Maps") and pans it clear of the card. Markers take keyboard focus (title = station and date; Enter selects). **Deviation from Stitch:** on desktop the details are a card in the map's corner, not a popup anchored to the marker: Leaflet's popup imposes its own font, colours and link styles over the Night dash tokens. Phones and tablets use Stitch's bottom panel.
- Writes to fill-ups refresh the map (`fuelKeys.locations` in `useSyncFuel`).

## 4. Plan

Each phase is approved before the next.

1. **Fill-up map** — built (this document).
2. **Station identification** — a user-owned `FuelStation` (source `OSM` or `USER`, the provider's id such as `node/123`, name, address, coordinates; unique per user and source id; no global station database) and a nullable `fuel_entries.station_id` (unlinking never deletes the fill-up; `stationName` is copied from the linked station so lists, search, CSV and the expense vendor keep working). Candidates come on an explicit tap only, from OpenStreetMap `amenity=fuel` data through one configurable, server-side, free endpoint (an Overpass-compatible `STATION_SEARCH_URL`; public instances for development, a self-hosted one for heavy use), searched around the fill-up's saved coordinates (the client sends the fill-up id, never coordinates), with distances shown and never auto-picked. The user's own stations nearby are offered first (no provider call); a manual name always works. Two pumps are never merged because they're close. Also: store the location's accuracy and capture time, and warn when the capture was far from the fill-up time; carry stations through backup and never across accounts on vehicle transfer.
3. **Station details** — visits, litres, spend, averages, first and last visit, most used vehicle, the station's fill-ups.
4. **Station analytics** — rankings, monthly spend per station, share of fuel spend, vehicle-wise use, and mileage observations: a full-tank sequence counts for a station only when the full tank that **opened** it (and every partial fill in it) was bought there; shown as "Observed mileage after full tanks filled at this station" with the sample size, nothing below 3 observations, and never a claim about fuel quality.
5. **Privacy, performance and docs** — authorization review, provider usage limits, historical records, an optional switch for the form's automatic location.
