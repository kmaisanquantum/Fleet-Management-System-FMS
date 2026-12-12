import { apiDel, apiGet, apiPost, apiPut } from "./client";
import type { DeviceAdapterInfo, DeviceCapabilities } from "./telemetry";

export interface DevicePosition {
  lat: number;
  lon: number;
  recorded_at: string | null;
  speed: number | null;
  heading: number | null;
  ignition: number | null;
}

export interface DeviceInventoryItem {
  id: string;
  device_identifier: string;
  device_type: string;
  device_model: string;
  vendor: string | null;
  brand: string | null;
  protocol: string | null;
  adapter_key: string | null;
  capabilities: DeviceCapabilities | null;
  client_id: string | null;
  status: "active" | "inactive" | "maintenance";
  vehicle_id: string | null;
  vehicle_number: string | null;
  registration_number: string | null;
  last_seen_at: string | null;
  firmware_version: string | null;
  notes: string | null;
  online: boolean;
  adapter: DeviceAdapterInfo | null;
  position: DevicePosition | null;
  registration_source: "manual" | "sync";
  created_at: string;
  updated_at: string;
}

export interface DeviceMapMarker {
  id: string;
  device_identifier: string;
  vendor: string | null;
  brand: string | null;
  device_model: string | null;
  adapter_key: string | null;
  status: DeviceInventoryItem["status"];
  last_seen_at: string | null;
  vehicle_id: string | null;
  vehicle_number: string | null;
  registration_number: string | null;
  lat: number;
  lon: number;
  speed: number | null;
  heading: number | null;
  ignition: number | null;
  recorded_at: string | null;
  online: boolean;
  registration_source: "manual" | "sync";
}

export interface DeviceSyncResult {
  discovered: number;
  updated: number;
  backfilledPositions: number;
  meshSatDevices?: number;
  meshSatPositions?: number;
}

export interface DeviceInventoryInput {
  deviceIdentifier: string;
  vehicleId?: string | null;
  vendor?: string;
  brand?: string;
  deviceModel?: string;
  protocol?: string;
  adapterKey?: string;
  status?: DeviceInventoryItem["status"];
  capabilities?: DeviceCapabilities;
  firmwareVersion?: string;
  notes?: string;
}

export const deviceInventoryApi = {
  list: (params: { q?: string; vendor?: string; adapterKey?: string; status?: string; source?: string } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value) query.set(key, value);
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return apiGet<{ data: DeviceInventoryItem[] }>(`/device-inventory${suffix}`);
  },
  adapters: () => apiGet<{ data: DeviceAdapterInfo[] }>("/device-inventory/adapters"),
  map: () => apiGet<{ data: DeviceMapMarker[] }>("/device-inventory/map"),
  sync: () => apiPost<{ data: DeviceSyncResult }>("/device-inventory/sync", {}),
  create: (body: DeviceInventoryInput) =>
    apiPost<{ data: DeviceInventoryItem }>("/device-inventory", body),
  update: (id: string, body: Partial<DeviceInventoryInput>) =>
    apiPut<{ data: DeviceInventoryItem }>(`/device-inventory/${encodeURIComponent(id)}`, body),
  remove: (id: string) => apiDel<{ message: string }>(`/device-inventory/${encodeURIComponent(id)}`),
};
