import "leaflet/dist/leaflet.css";

import { FUEL_UNIT, type FuelLocation, type Vehicle } from "@automate/shared";
import { DivIcon, latLngBounds, type Layer, Marker } from "leaflet";
import { type MarkerCluster, MarkerClusterGroup } from "leaflet.markercluster";
import { BadgeCheck, ExternalLink, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { IdentifyStation } from "@/features/fuel/components/identify-station";
import { FUEL_TYPE_LABELS, vehicleName } from "@/features/garage/constants";
import { MAP_ATTRIBUTION, MAP_TILES } from "@/lib/map-tiles";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDistance,
  formatRegistration,
  formatVolume,
} from "@/utils/format";

// Icons are static markup with token classes only: no record text ever goes into their HTML.
const pin = (size: number, classes: string) =>
  new DivIcon({
    className: "",
    html: `<span class="block size-full rounded-full border-2 ${classes}"></span>`,
    iconSize: [size, size],
  });
/** A fill-up whose station isn't identified, and one whose station the user confirmed. */
const FILL_UP = pin(16, "border-muted-foreground bg-card");
const IDENTIFIED = pin(16, "border-primary bg-card");
const iconOf = (point: FuelLocation) => (point.stationId ? IDENTIFIED : FILL_UP);
const SELECTED = pin(20, "border-background bg-primary");
const clusterIcon = (cluster: MarkerCluster) =>
  new DivIcon({
    className: "",
    html: `<span class="flex size-full items-center justify-center rounded-full border-2 border-background bg-primary font-mono text-xs text-primary-foreground tabular-nums">${cluster.getChildCount()}</span>`,
    iconSize: [32, 32],
  });

/**
 * Stitch "Fuel — Stations — Desktop / Mobile": every located fill-up on an OpenStreetMap map,
 * grouped into numbered clusters where they're close, fitted to the records. Selecting one shows
 * its details. Never asks for the device's position. Loaded lazily (Leaflet stays out of the main
 * bundle). Deviation: on desktop the details are a card in the map's corner, not a popup anchored
 * to the marker: Leaflet's popup brings its own font, colours and link styles over the Night dash
 * tokens. Phones and tablets keep Stitch's bottom panel.
 */
export default function FuelMap({
  points,
  vehicles,
}: {
  points: FuelLocation[];
  vehicles: Vehicle[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = points.find((point) => point.id === selectedId);
  const vehicle = vehicles.find((item) => item.id === selected?.vehicleId);
  const bounds = latLngBounds(points.map((point) => [point.latitude, point.longitude]));

  return (
    <div className="relative isolate overflow-hidden rounded-xl border">
      <MapContainer
        bounds={bounds.pad(0.1)}
        maxZoom={18}
        scrollWheelZoom={false}
        className="h-[420px] w-full md:h-[520px]"
        aria-label="Map of your fill-ups"
      >
        <TileLayer url={MAP_TILES} attribution={MAP_ATTRIBUTION} maxZoom={19} />
        <FillUpMarkers points={points} selectedId={selectedId} onSelect={setSelectedId} />
      </MapContainer>
      {selected && (
        <section
          aria-label="Fill-up details"
          aria-live="polite"
          className="absolute inset-x-0 bottom-0 z-[1001] rounded-t-xl border-t bg-popover p-4 text-popover-foreground shadow-md lg:inset-x-auto lg:bottom-3 lg:left-3 lg:w-80 lg:rounded-xl lg:border"
        >
          <FillUpDetails point={selected} vehicle={vehicle} onClose={() => setSelectedId(null)} />
        </section>
      )}
    </div>
  );
}

/** The markers, managed by the cluster layer (not React), refitted whenever the records change. */
function FillUpMarkers({
  points,
  selectedId,
  onSelect,
}: {
  points: FuelLocation[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const map = useMap();
  const markers = useRef(new Map<string, Marker>());
  // Refit only for a different set of fill-ups: linking a station mustn't reset the user's view.
  const fitted = useRef("");
  useMapEvents({ click: () => onSelect(null) });

  useEffect(() => {
    const group = new MarkerClusterGroup({
      showCoverageOnHover: false,
      iconCreateFunction: clusterIcon,
    });
    markers.current = new Map(
      points.map((point) => [
        point.id,
        new Marker([point.latitude, point.longitude], {
          icon: iconOf(point),
          // An accessible name for keyboard users (markers take focus; Enter selects).
          title: `${point.stationName ?? "Fill-up"}, ${formatDate(point.filledAt)}`,
          keyboard: true,
        }).on("click", () => onSelect(point.id)),
      ]),
    );
    group.addLayers([...markers.current.values()]);
    // shortcut: the plugin's types describe Leaflet 2 (its runtime supports 1.9); drop the cast
    // when the app moves to Leaflet 2.
    const layer = group as unknown as Layer;
    map.addLayer(layer);
    const ids = points.map((point) => point.id).join();
    if (ids !== fitted.current) map.fitBounds(group.getBounds().pad(0.1), { maxZoom: 16 });
    fitted.current = ids;
    return () => void map.removeLayer(layer);
  }, [map, points, onSelect]);

  useEffect(() => {
    const point = points.find((item) => item.id === selectedId);
    const marker = point && markers.current.get(point.id);
    if (!point || !marker) return;
    marker.setIcon(SELECTED);
    // Keep it clear of the details card, which covers the map's lower part (about 260 px).
    map.panInside(marker.getLatLng(), { paddingBottomRight: [0, 280] });
    return () => void marker.setIcon(iconOf(point));
  }, [map, selectedId, points]);

  return null;
}

function FillUpDetails({
  point,
  vehicle,
  onClose,
}: {
  point: FuelLocation;
  vehicle: Vehicle | undefined;
  onClose: () => void;
}) {
  const [identifying, setIdentifying] = useState(false);
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-medium break-words">{point.stationName ?? "Fill-up"}</h2>
          <p className="text-muted-foreground tabular-nums">{formatDateTime(point.filledAt)}</p>
          {point.stationId ? (
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary">
              <BadgeCheck className="size-3.5" aria-hidden />
              Station confirmed by you
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-muted-foreground">Station not identified</p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="flex flex-col gap-0.5">
        <p className="tabular-nums">
          {formatVolume(point.quantity, FUEL_UNIT[point.fuelType])} ·{" "}
          {formatCurrency(point.totalAmount)}
        </p>
        <p className="tabular-nums">
          {FUEL_TYPE_LABELS[point.fuelType]} · {formatDistance(point.odometerKm)}
        </p>
        {vehicle && (
          <p className="text-muted-foreground">
            {vehicleName(vehicle)} · {formatRegistration(vehicle.registrationNumber)}
          </p>
        )}
        {point.location && <p className="text-muted-foreground">{point.location}</p>}
      </div>
      <div className="flex gap-2 *:flex-1">
        {point.stationId && (
          <Button variant="outline" size="sm" asChild>
            <Link to={`/fuel/stations/${point.stationId}`}>View station</Link>
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setIdentifying(true)}>
          {point.stationId ? "Change station" : "Identify station"}
        </Button>
      </div>
      <IdentifyStation fill={point} open={identifying} onOpenChange={setIdentifying} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <Link
          to={`/fuel/${point.vehicleId}/${point.id}/edit`}
          className="font-medium text-primary hover:underline"
        >
          Edit fill-up
        </Link>
        <a
          // A link, not an API: opens the maps app or site with these coordinates; no key, no cost.
          href={`https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-muted-foreground hover:underline"
        >
          Open in Google Maps
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
    </div>
  );
}
