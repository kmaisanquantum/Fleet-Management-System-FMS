import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { DeviceMapMarker } from "../api/deviceInventory";

const DEFAULT_CENTER: [number, number] = [-9.4438, 147.1803];
const TILE_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}";
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, USGS, Intermap, INCREMENT P, ' +
  "&copy; OpenStreetMap contributors, and the GIS User Community";

const STATUS_COLOR: Record<DeviceMapMarker["status"], string> = {
  active: "#2DD4A7",
  maintenance: "#F5A623",
  inactive: "#8A97AC",
};

function fmtTime(value: string | null): string {
  if (!value) return "—";
  const hasZone = /[zZ]$|[+-]\d{2}:\d{2}$/.test(value);
  const normalized = hasZone ? value : value.replace(" ", "T") + "Z";
  const date = new Date(normalized);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-AU", { timeZone: "Pacific/Port_Moresby", hour12: false });
}

function markerColor(device: DeviceMapMarker): string {
  return device.online ? STATUS_COLOR[device.status] : "#EF4B4B";
}

function FitDeviceBounds({
  devices,
  selected,
}: {
  devices: DeviceMapMarker[];
  selected: DeviceMapMarker | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (selected) {
      map.flyTo([selected.lat, selected.lon], 14, { duration: 0.6 });
      return;
    }
    if (devices.length === 1) {
      map.setView([devices[0].lat, devices[0].lon], 12);
    } else if (devices.length > 1) {
      map.fitBounds(
        devices.map((device) => [device.lat, device.lon] as [number, number]),
        { padding: [40, 40], maxZoom: 12 }
      );
    }
    // Only refit when the device set or selection changes, not on every poll
    // where the same devices report the same coordinates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, devices.map((device) => `${device.id}:${device.lat},${device.lon}`).join("|"), map]);

  return null;
}

export default function DeviceInventoryMap({
  devices,
  selectedId,
  onSelect,
  loading = false,
}: {
  devices: DeviceMapMarker[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  loading?: boolean;
}) {
  const selected = useMemo(
    () => devices.find((device) => device.id === selectedId) ?? null,
    [devices, selectedId]
  );

  return (
    <div className="relative bg-base-900 border border-base-700 rounded-xl overflow-hidden h-[260px]">
      <MapContainer center={DEFAULT_CENTER} zoom={11} scrollWheelZoom className="w-full h-full">
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />
        <FitDeviceBounds devices={devices} selected={selected} />
        {devices.map((device) => {
          const active = device.id === selectedId;
          const color = markerColor(device);
          return (
            <CircleMarker
              key={device.id}
              center={[device.lat, device.lon]}
              radius={active ? 11 : 7}
              pathOptions={{
                color: active ? "#F5A623" : color,
                fillColor: color,
                fillOpacity: 0.85,
                weight: active ? 3 : 2,
              }}
              eventHandlers={{ click: () => onSelect(device.id) }}
            >
              <Popup>
                <div className="text-xs space-y-1 min-w-[190px]">
                  <div className="font-bold text-ink-100 font-mono">{device.device_identifier}</div>
                  <div className="text-ink-500">
                    {[device.vendor, device.brand, device.device_model].filter(Boolean).join(" · ") || "Unknown hardware"}
                  </div>
                  <div className="flex items-center gap-1">
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] ${
                        device.online
                          ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                          : "bg-signal-red/15 text-signal-red border-signal-red/30"
                      }`}
                    >
                      {device.online ? "Online" : "Offline"}
                    </span>
                    <span className="px-2 py-0.5 rounded border border-base-600 bg-base-700 text-[11px] text-ink-300">
                      {device.registration_source === "sync" ? "Synced" : "Manual"}
                    </span>
                  </div>
                  <div>{device.vehicle_number ? `${device.vehicle_number} · ${device.registration_number}` : "Unassigned"}</div>
                  <div>Speed: {device.speed != null ? `${device.speed} km/h` : "—"}</div>
                  <div>Last fix: {fmtTime(device.recorded_at ?? device.last_seen_at)}</div>
                  <div className="flex gap-2 pt-1">
                    <Link
                      to={`/telemetry/device/${encodeURIComponent(device.device_identifier)}`}
                      className="text-brand hover:text-brand-strong"
                    >
                      Telemetry
                    </Link>
                    {device.vehicle_id && (
                      <Link
                        to={`/vehicles/${encodeURIComponent(device.vehicle_id)}`}
                        className="text-brand hover:text-brand-strong"
                      >
                        Vehicle
                      </Link>
                    )}
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      <div className="absolute top-3 right-3 z-[500] rounded-lg border border-base-700 bg-base-950/90 px-3 py-2 text-[11px] text-ink-300 shadow-lg">
        <div className="font-semibold text-ink-100 mb-1">Devices on map</div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" /> Online
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-signal-red" /> Offline
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-brand" /> Maintenance
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-ink-500" /> Inactive
        </div>
      </div>

      {!loading && devices.length === 0 && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-base-950/70 p-4">
          <div className="panel p-4 max-w-sm text-center">
            <div className="text-sm font-semibold text-ink-100">No device GPS fixes yet</div>
            <p className="text-xs text-ink-500 mt-1">
              Press Sync devices to import trackers that have already reported telemetry. A new tracker appears
              here as soon as it reports a position.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
