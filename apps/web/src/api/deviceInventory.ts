import { apiDel, apiGet, apiPost, apiPut } from "./client";
import type { DeviceAdapterInfo, DeviceCapabilities } from "./telemetry";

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
  created_at: string;
  updated_at: string;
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
  list: (params: { q?: string; vendor?: string; adapterKey?: string; status?: string } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value) query.set(key, value);
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return apiGet<{ data: DeviceInventoryItem[] }>(`/device-inventory${suffix}`);
  },
  adapters: () => apiGet<{ data: DeviceAdapterInfo[] }>("/device-inventory/adapters"),
  create: (body: DeviceInventoryInput) =>
    apiPost<{ data: DeviceInventoryItem }>("/device-inventory", body),
  update: (id: string, body: Partial<DeviceInventoryInput>) =>
    apiPut<{ data: DeviceInventoryItem }>(`/device-inventory/${encodeURIComponent(id)}`, body),
  remove: (id: string) => apiDel<{ message: string }>(`/device-inventory/${encodeURIComponent(id)}`),
};
