import "leaflet/dist/leaflet.css";

import { CircleMarker, MapContainer, TileLayer } from "react-leaflet";

import { MAP_ATTRIBUTION, MAP_TILES } from "@/lib/map-tiles";

/** Where a station is, on the free tiles. Loaded lazily (Leaflet only comes with a map). */
export default function StationMap({
  name,
  latitude,
  longitude,
}: {
  name: string;
  latitude: number;
  longitude: number;
}) {
  return (
    <MapContainer
      center={[latitude, longitude]}
      zoom={16}
      scrollWheelZoom={false}
      className="h-56 w-full rounded-lg"
      aria-label={`Map of ${name}`}
    >
      <TileLayer url={MAP_TILES} attribution={MAP_ATTRIBUTION} />
      <CircleMarker
        center={[latitude, longitude]}
        radius={8}
        // As the fill-up map draws a confirmed station: a card-coloured dot with a primary ring.
        pathOptions={{
          color: "var(--primary)",
          weight: 3,
          fillColor: "var(--card)",
          fillOpacity: 1,
        }}
      />
    </MapContainer>
  );
}
