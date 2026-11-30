import { api } from "./client";

export interface GlobalSummary {
  generatedAt: string;
  vehicles: {
    total: number;
    devices: number;
    onlineDevices: number;
    offlineDevices: number;
  };
  exceptions: {
    critical: number;
    warning: number;
    info: number;
    open: number;
  };
  alerts: { unacknowledged: number };
  commands: { pending: number };
  scope: { clientId: string | null };
}

export interface GlobalNotification {
  id: string;
  kind: "exception" | "alert";
  severity: "critical" | "warning" | "info" | string;
  title: string;
  message: string;
  created_at: string;
  vehicle_number: string | null;
  href: string;
}

export interface ScopeClient {
  id: string;
  name: string;
}

export interface ScopeOptions {
  clients: ScopeClient[];
  selectedClientId: string | null;
  canSelectAll: boolean;
}

export const globalApi = {
  summary: () => api.get<{ data: GlobalSummary }>("/global/summary"),
  notifications: () => api.get<{ data: { generatedAt: string; items: GlobalNotification[] } }>("/global/notifications"),
  scopeOptions: () => api.get<{ data: ScopeOptions }>("/global/scope-options"),
};
