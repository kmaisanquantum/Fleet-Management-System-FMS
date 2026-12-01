/**
 * Client for the fleet telemetry API (`/api/telemetry`), which is mounted
 * outside the `/api/v1` prefix used by the rest of the FMS API.
 */
import { getScopeClientId, getToken, isTokenExpiring, refreshAccessToken } from "./client";

const TELEMETRY_BASE = "/api/telemetry";

async function authorizedFetch(
  url: string,
  init: RequestInit = {},
  retried = false
): Promise<Response> {
  let token = getToken();
  if (isTokenExpiring(token)) token = await refreshAccessToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const scopeClientId = getScopeClientId();
  if (scopeClientId) headers.set("X-FMS-Client-Id", scopeClientId);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && !retried) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return authorizedFetch(url, init, true);
  }
  return res;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await authorizedFetch(`${TELEMETRY_BASE}${path}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || "Request failed");
  }
  return res.json();
}

async function postJson<T>(path: string, body?: unknown): Promise<T> {
  const res = await authorizedFetch(`${TELEMETRY_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}

export interface TelemetryLatest {
  vehicle_id: string;
  vehicle_number: string;
  registration_number: string;
  make: string;
  model: string;
  department: string | null;
  client_id: string | null;
  client_name: string | null;
  lat: number | null;
  lon: number | null;
  fuel_level_pct: number | null;
  recorded_at: string | null;
  /** Most recent successful ingest, falling back to the last GPS fix. */
  last_seen_at: string | null;
  /** True when last_seen_at is within DEVICE_OFFLINE_MINUTES (default 15). */
  online: boolean;
  computed_status: string | null;
  speed: number | null;
  heading: number | null;
  ignition: number | null;
  sats: number | null;
  fuel_liters: number | null;
  imei: string | null;
  gsm_signal: number | null;
  source: string | null;
  io_json: string | null;
}

export interface TelemetryVehicleSummary {
  vehicle_id: string;
  vehicle_number: string;
  registration_number: string;
  client_id: string | null;
  client_name: string | null;
  distance_km: number;
  fuel_refueled_liters: number;
  fuel_consumed_liters: number;
  fuel_efficiency_l_per_100km: number | null;
  fix_count: number;
  last_fix_at: string | null;
}

export interface TelemetryEvent {
  id: string;
  created_at: string;
  severity: "critical" | "warning" | "info";
  category: string;
  rule_code: string;
  description: string;
  status: string;
  vehicle_id: string | null;
  vehicle_number: string | null;
}

export interface TelemetrySummary {
  from: string;
  to: string;
  clients_scoped: string;
  vehicles: TelemetryVehicleSummary[];
  events: TelemetryEvent[];
  totals: {
    distance_km: number;
    fuel_refueled_liters: number;
    fuel_consumed_liters: number;
    event_count: number;
  };
}

export const telemetryApi = {
  latest: () => getJson<{ data: TelemetryLatest[] }>("/latest"),
  summary: (from: string, to: string) =>
    getJson<{ data: TelemetrySummary }>(
      `/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    ),
  exportCsv: async (from: string, to: string): Promise<Blob> => {
    const res = await authorizedFetch(
      `${TELEMETRY_BASE}/export?format=csv&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || "Export failed");
    }
    return res.blob();
  },

  /** Decoded IO feature grid + recent telemetry events for a device. */
  features: (imei: string) => getJson<{ data: DeviceFeatures }>(`/features/${encodeURIComponent(imei)}`),

  commands: {
    issue: (body: {
      imei: string;
      type: "setparam" | "setdigout" | "diagnostic" | "raw" | "camreq";
      params?: Record<string, string | number | boolean>;
      /** Required for an ignition cut (setdigout 1); stored on the command. */
      reason?: string;
      /** Admin-only override of the moving-vehicle ignition-cut guard. */
      force?: boolean;
    }) =>
      postJson<{ data: DeviceCommand; message: string }>("/commands", body),
    list: (imei?: string) =>
      getJson<{ data: DeviceCommand[] }>(`/commands${imei ? `?imei=${encodeURIComponent(imei)}` : ""}`),
    cancel: (id: string) => postJson<{ data: DeviceCommand; message: string }>(`/commands/${id}/cancel`),
  },

  /** Camera / sensor captures recorded against a device, most recent first. */
  media: (imei?: string) =>
    getJson<{ data: DeviceMedia[] }>(`/media${imei ? `?imei=${encodeURIComponent(imei)}` : ""}`),
};

/** Camera/sensor capture stored in `device_media`. */
export interface DeviceMedia {
  id: string;
  device_id: string;
  vehicle_id: string | null;
  client_id: string | null;
  trigger_type: string;
  camera_channel: number | null;
  media_type: string;
  storage_url: string;
  captured_at: string;
  metadata_json: string | null;
  created_at: string;
}

/** Device hardware capability flags (from `gps_devices.capabilities`). */
export interface DeviceCapabilities {
  has_fuel_rs232?: boolean;
  has_can_j1939?: boolean;
  has_ble_sensors?: boolean;
  has_camera?: boolean;
  dout_count?: number;
}

/** Vendor/protocol adapter metadata exposed by the API. */
export interface DeviceAdapterInfo {
  key: string;
  label: string;
  description: string;
  vendor: string;
  protocol: string;
  transport_type: string;
  default_model: string;
  supports_configuration: boolean;
  supports_commands: boolean;
  default_capabilities: DeviceCapabilities;
}

export interface IoFeature {
  io_id: number;
  feature_key: string;
  label: string;
  value_type: string;
  scale_factor: number;
  value: number | null;
  scaled_value: number | null;
}

export interface DeviceEvent {
  id: string;
  created_at: string;
  severity: "critical" | "warning" | "info";
  category: string;
  type: string | null;
  rule_code: string;
  description: string;
  status: string;
}

export interface DeviceFeatures {
  imei: string;
  vehicle_id: string;
  client_id: string | null;
  /** Tracker hardware model, e.g. "FMB125". */
  device_model: string | null;
  vendor: string | null;
  brand: string | null;
  protocol: string | null;
  adapter_key: string | null;
  /** Integration adapter; drives which configuration/command tabs are available. */
  adapter: DeviceAdapterInfo | null;
  /** Hardware capability flags; null when the device has none recorded. */
  capabilities: DeviceCapabilities | null;
  vehicle_number: string | null;
  registration_number: string | null;
  last_seen_at: string | null;
  /** Per-device last successful ingest (offline watchdog). */
  device_last_seen_at: string | null;
  online: boolean;
  live: {
    recorded_at: string;
    lat: number | null;
    lon: number | null;
    sats: number | null;
    speed_kmh: number | null;
    ignition: number | null;
    fuel_liters: number | null;
    ext_voltage_v: number | null;
    int_battery_v: number | null;
    odometer_km: number | null;
    movement: number | null;
    driver_id: string | null;
  } | null;
  features: IoFeature[];
  events: DeviceEvent[];
}

export type CommandStatus = "queued" | "sent" | "applied" | "acked" | "acknowledged" | "failed" | "expired";

export interface DeviceCommand {
  id: string;
  imei: string;
  vehicle_id: string | null;
  command_type: "setparam" | "setdigout" | "diagnostic" | "raw" | "camreq";
  payload_json: string;
  raw_command: string | null;
  status: CommandStatus;
  requested_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string | null;
  sent_at: string | null;
  response_text: string | null;
  response_payload: string | null;
  reason: string | null;
  acked_at: string | null;
  vehicle_number?: string | null;
  client_id?: string | null;
}

export interface ParamMapRow {
  id: string;
  feature_key: string;
  param_id: number;
  description: string | null;
}
