import { env } from "@/lib/env";

/**
 * The one map provider setting for every Leaflet map (Trips, Fuel): any {z}/{x}/{y} raster tiles,
 * OpenStreetMap's own when unset (free, light use only, attribution required).
 * Blank counts as unset (a Docker build argument may pass an empty string).
 */
export const MAP_TILES = env.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
