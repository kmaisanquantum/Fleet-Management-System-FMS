import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { telemetryApi, TelemetryLatest } from "../api/telemetry";

const DEFAULT_CENTER: [number, number] = [-9.4438, 147.1803];
const TILE_PROVIDERS = [
  {
    name: "Esri Street",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution:
      '&copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, ' +
      "Esri Japan, METI, Esri China (Hong Kong), Esri Korea, Esri (Thailand), NGCC, " +
      "&copy; OpenStreetMap contributors, and the GIS User Community",
  },
  {
    name: "Esri Topo",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    attribution:
      '&copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, ' +
      "&copy; OpenStreetMap contributors, and the GIS User Community",
  },
  {
    name: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
] as const;

type VehicleState = "moving" | "idle" | "stationary" | "offline";

const STATE_STYLE: Record<VehicleState, { label: string; color: string; pill: string; dot: string }> = {
  moving: { label: "Moving", color: "#2DD4A7", pill: "bg-emerald-500/15 text-emerald-400", dot: "beacon-green" },
  idle: { label: "Idle", color: "#F5A623", pill: "bg-amber-400/15 text-brand", dot: "beacon-yellow" },
  stationary: { label: "Stationary", color: "#8A97AC", pill: "bg-base-600 text-ink-300", dot: "beacon-grey" },
  offline: { label: "Offline", color: "#EF4B4B", pill: "bg-signal-red/15 text-signal-red", dot: "beacon-red" },
};

function vehicleState(vehicle: TelemetryLatest): VehicleState {
  if (!vehicle.online) return "offline";
  const computed = (vehicle.computed_status ?? "").toLowerCase();
  if (computed.includes("moving") || (vehicle.speed ?? 0) > 5) return "moving";
  if (computed.includes("idle") || vehicle.ignition === 1) return "idle";
  return "stationary";
}

function fmtTime(value: string | null): string {
  if (!value) return "—";
  const hasZone = /[zZ]$|[+-]\d{2}:\d{2}$/.test(value);
  const normalized = hasZone ? value : value.replace(" ", "T") + "Z";
  const date = new Date(normalized);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleTimeString("en-AU", { timeZone: "Pacific/Port_Moresby", hour12: false });
}

function MapFocus({
  focusKey,
  points,
  selected,
}: {
  focusKey: string;
  points: [number, number][];
  selected: [number, number] | null;
}) {
  const map = useMap();
  const selectedLat = selected?.[0];
  const selectedLon = selected?.[1];

  useEffect(() => {
    if (selectedLat != null && selectedLon != null) {
      // Defer until the map has finished its initial fit when a deep link
      // selects a vehicle before the first tile/layout pass.
      const timer = window.setTimeout(() => {
        map.setView([selectedLat, selectedLon], 14);
      }, 250);
      return () => window.clearTimeout(timer);
    }
    if (points.length === 1) {
      map.setView(points[0], 12);
    } else if (points.length > 1) {
      map.fitBounds(points, { padding: [40, 40], maxZoom: 12 });
    }
    // focusKey captures the current point set; depending on the arrays would
    // re-fit the map on every 15s poll even when nothing moved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, map, selectedLat, selectedLon]);

  return null;
}

/**
 * Switches basemap providers if tiles repeatedly fail, so a blocked CDN does
 * not leave the map blank or surface raw Leaflet tile errors.
 */
function ResilientTileLayer() {
  const [providerIndex, setProviderIndex] = useState(0);
  const tileErrorsRef = useRef(0);

  const handleTileError = useCallback(() => {
    tileErrorsRef.current += 1;
    if (tileErrorsRef.current < 4) return;
    tileErrorsRef.current = 0;
    setProviderIndex((current) => (current + 1 < TILE_PROVIDERS.length ? current + 1 : current));
  }, []);

  const handleTileLoad = useCallback(() => {
    tileErrorsRef.current = 0;
  }, []);

  const provider = TILE_PROVIDERS[providerIndex];
  return (
    <TileLayer
      key={provider.url}
      url={provider.url}
      attribution={provider.attribution}
      maxZoom={19}
      eventHandlers={{ tileerror: handleTileError, tileload: handleTileLoad }}
    />
  );
}

export default function FleetLiveMap({
  onEmptyChange,
  onOpenMeshSat,
  focusVehicleId,
  focusImei,
}: {
  onEmptyChange?: (empty: boolean) => void;
  onOpenMeshSat?: () => void;
  focusVehicleId?: string;
  focusImei?: string;
}) {
  const [vehicles, setVehicles] = useState<TelemetryLatest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VehicleState>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await telemetryApi.latest();
      setVehicles(res.data);
      setError(null);
      setLastRefresh(new Date());
    } catch (err: any) {
      setError(err.message || "Failed to load live positions");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(interval);
  }, [load]);

  useEffect(() => {
    const hasPosition = vehicles.some((vehicle) => vehicle.lat !== null && vehicle.lon !== null);
    if (!loading && !hasPosition) onEmptyChange?.(true);
  }, [loading, vehicles, onEmptyChange]);

  // Deep link from Device Inventory: an IMEI identifies one tracker, so it wins
  // over the vehicle binding when both are present.
  const focusAppliedRef = useRef(false);
  useEffect(() => {
    if (focusAppliedRef.current || (!focusVehicleId && !focusImei) || vehicles.length === 0) return;
    const match =
      (focusImei ? vehicles.find((vehicle) => vehicle.imei === focusImei) : undefined) ??
      (focusVehicleId ? vehicles.find((vehicle) => vehicle.vehicle_id === focusVehicleId) : undefined);
    if (match) {
      setSelectedId(match.vehicle_id);
      focusAppliedRef.current = true;
    }
  }, [focusVehicleId, focusImei, vehicles]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return vehicles.filter((vehicle) => {
      const state = vehicleState(vehicle);
      if (statusFilter !== "all" && state !== statusFilter) return false;
      if (!term) return true;
      return [vehicle.vehicle_number, vehicle.registration_number, vehicle.imei]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [vehicles, search, statusFilter]);

  const located = filtered.filter((vehicle) => vehicle.lat !== null && vehicle.lon !== null);
  const locatedCount = vehicles.filter((vehicle) => vehicle.lat !== null && vehicle.lon !== null).length;
  const markerOrder: Record<VehicleState, number> = { offline: 0, stationary: 1, idle: 2, moving: 3 };
  const markers = [...located].sort((a, b) => {
    if (a.vehicle_id === selectedId) return 1;
    if (b.vehicle_id === selectedId) return -1;
    return markerOrder[vehicleState(a)] - markerOrder[vehicleState(b)];
  });
  const points = located.map((vehicle) => [vehicle.lat!, vehicle.lon!] as [number, number]);
  const selected = vehicles.find((vehicle) => vehicle.vehicle_id === selectedId) ?? null;
  const selectedPoint =
    selected && selected.lat !== null && selected.lon !== null
      ? ([selected.lat, selected.lon] as [number, number])
      : null;
  const focusKey = selectedPoint
    ? `selected:${selectedPoint[0]},${selectedPoint[1]}`
    : `all:${points.map((point) => point.join(",")).join("|")}`;

  const counts = useMemo(() => {
    const next: Record<VehicleState, number> = { moving: 0, idle: 0, stationary: 0, offline: 0 };
    for (const vehicle of vehicles) next[vehicleState(vehicle)] += 1;
    return next;
  }, [vehicles]);

  return (
    <div className="flex flex-col xl:flex-row gap-4">
      <aside className="panel xl:w-80 shrink-0 flex flex-col overflow-hidden max-h-[calc(100vh-200px)] min-h-[520px]">
        <div className="p-3 border-b border-base-700 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] uppercase tracking-widest text-ink-500">Fleet Live Map</div>
              <div className="text-sm font-semibold text-ink-100">
                {vehicles.length} vehicle{vehicles.length === 1 ? "" : "s"}
                {selected ? <span className="text-brand"> · {selected.vehicle_number}</span> : null}
              </div>
            </div>
            <button onClick={() => void load()} className="btn-secondary text-xs px-3 py-1.5" disabled={loading}>
              {loading ? "Loading…" : "Refresh"}
            </button>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vehicle / registration / IMEI…"
            className="input text-xs bg-base-900 border-base-700 text-ink-100"
          />
          <div className="flex flex-wrap gap-1">
            {(["all", "moving", "idle", "stationary", "offline"] as const).map((key) => (
              <button
                key={key}
                onClick={() => setStatusFilter(key)}
                className={`px-2 py-1 rounded text-[11px] font-medium ${
                  statusFilter === key ? "bg-amber-400 text-[#070B14]" : "bg-base-800 text-ink-400 hover:text-ink-100"
                }`}
              >
                {key === "all" ? "All" : STATE_STYLE[key].label}
                {key !== "all" ? ` ${counts[key]}` : ""}
              </button>
            ))}
          </div>
          <div className="text-[11px] text-ink-500">
            {lastRefresh
              ? `Updated ${lastRefresh.toLocaleTimeString("en-AU", { timeZone: "Pacific/Port_Moresby", hour12: false })} PGT · ${locatedCount} with GPS fix · auto-refresh 15s`
              : "Waiting for positions…"}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-base-800">
          {filtered.length === 0 ? (
            <div className="p-4 text-xs text-ink-500">
              {vehicles.length === 0 ? (
                <>
                  No FMS vehicles are registered yet.{" "}
                  <Link to="/vehicles" className="text-brand hover:text-brand-strong">
                    Add a vehicle
                  </Link>
                  .
                </>
              ) : (
                "No vehicles match this filter."
              )}
            </div>
          ) : (
            filtered.map((vehicle) => {
              const state = vehicleState(vehicle);
              const style = STATE_STYLE[state];
              const active = selectedId === vehicle.vehicle_id;
              return (
                <button
                  key={vehicle.vehicle_id}
                  onClick={() => setSelectedId(vehicle.vehicle_id)}
                  className={`w-full text-left p-3 transition-colors ${active ? "bg-base-700/70" : "hover:bg-base-800/60"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink-100 truncate">{vehicle.vehicle_number}</div>
                      <div className="text-[11px] text-ink-500 font-mono truncate">{vehicle.registration_number}</div>
                    </div>
                    <span className={`pill ${style.pill}`}>
                      <span className={`beacon ${style.dot}`} />
                      {style.label}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-ink-400">
                    <span>{vehicle.speed != null ? `${vehicle.speed} km/h` : "Speed —"}</span>
                    <span className="font-mono">{vehicle.imei ?? "No IMEI"}</span>
                    <span>{vehicle.lat != null && vehicle.lon != null ? "GPS fix" : "No fix"}</span>
                    <span>Seen {fmtTime(vehicle.last_seen_at ?? vehicle.recorded_at)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <div className="flex-1 min-w-0 space-y-3">
        <div className="relative bg-base-900 border border-base-700 rounded-xl overflow-hidden h-[calc(100vh-200px)] min-h-[520px]">
          {error && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[1000] max-w-[90%] rounded-lg border border-brand/40 bg-base-950/95 px-3 py-2 text-xs text-brand shadow-lg">
              Live positions unavailable. Retrying every 15s.
            </div>
          )}
          <MapContainer center={DEFAULT_CENTER} zoom={11} scrollWheelZoom className="w-full h-full">
            <ResilientTileLayer />
            <MapFocus focusKey={focusKey} points={points} selected={selectedPoint} />
            {markers.map((vehicle) => {
              const state = vehicleState(vehicle);
              const style = STATE_STYLE[state];
              const active = selectedId === vehicle.vehicle_id;
              return (
                <CircleMarker
                  key={vehicle.vehicle_id}
                  center={[vehicle.lat!, vehicle.lon!]}
                  radius={active ? 11 : 7}
                  pathOptions={{
                    color: active ? "#F5A623" : style.color,
                    fillColor: style.color,
                    fillOpacity: 0.85,
                    weight: active ? 3 : 2,
                  }}
                  eventHandlers={{ click: () => setSelectedId(vehicle.vehicle_id) }}
                >
                  <Popup>
                    <div className="text-xs space-y-1 min-w-[180px]">
                      <div className="font-bold text-ink-100">{vehicle.vehicle_number}</div>
                      <div className="text-ink-500">{vehicle.registration_number}</div>
                      <div>
                        <span className={`pill ${style.pill}`}>{style.label}</span>
                      </div>
                      <div>Speed: {vehicle.speed != null ? `${vehicle.speed} km/h` : "—"}</div>
                      <div>Ignition: {vehicle.ignition === 1 ? "ON" : "OFF"}</div>
                      <div>Last seen: {fmtTime(vehicle.last_seen_at ?? vehicle.recorded_at)}</div>
                      <div className="flex gap-2 pt-1">
                        <Link
                          to={`/vehicles/${encodeURIComponent(vehicle.vehicle_id)}`}
                          className="text-brand hover:text-brand-strong"
                        >
                          Vehicle
                        </Link>
                        {vehicle.imei && (
                          <Link
                            to={`/telemetry/device/${encodeURIComponent(vehicle.imei)}`}
                            className="text-brand hover:text-brand-strong"
                          >
                            Device
                          </Link>
                        )}
                        {vehicle.imei && (
                          <Link
                            to={`/device-configurator/${encodeURIComponent(vehicle.imei)}`}
                            className="text-brand hover:text-brand-strong"
                          >
                            Configure
                          </Link>
                        )}
                      </div>
                    </div>
                  </Popup>
                </CircleMarker>
              );
            })}
          </MapContainer>

          {!loading && !error && located.length === 0 && (
            <div className="absolute inset-0 z-[500] flex items-center justify-center bg-base-950/70 p-4">
              <div className="panel p-4 max-w-sm text-center space-y-3">
                <div>
                  <div className="text-sm font-semibold text-ink-100">No FMS positions to plot</div>
                  <p className="text-xs text-ink-500 mt-1">
                    {vehicles.length === 0
                      ? "No FMS vehicles are registered yet. Add a vehicle and bind its tracker to see it here."
                      : filtered.length === 0
                        ? "No vehicles match this filter. Clear the search or status filter."
                        : "The matching vehicles have no GPS fix yet. Clear the filter or wait for the next tracker report."}
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {onOpenMeshSat && (
                    <button onClick={onOpenMeshSat} className="btn-secondary text-xs px-3 py-1.5">
                      Open MeshSat map
                    </button>
                  )}
                  <Link to="/vehicles" className="btn-secondary text-xs px-3 py-1.5">
                    Vehicles Register
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
