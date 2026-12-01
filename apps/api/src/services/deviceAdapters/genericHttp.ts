import type { DeviceAdapter } from "./types";

/** Any vendor that can emit the platform's normalized HTTP/JSON telemetry. */
export const genericHttpAdapter: DeviceAdapter = {
  key: "generic-http",
  label: "Generic HTTP / JSON",
  description: "Monitoring-only adapter for vendors that push normalized JSON telemetry to the API.",
  vendor: "Generic",
  protocol: "http-json",
  transportType: "generic",
  defaultModel: "Generic tracker",
  supportsConfiguration: false,
  supportsCommands: false,
  defaultCapabilities: {
    has_fuel_rs232: false,
    has_can_j1939: false,
    has_ble_sensors: false,
    has_camera: false,
    dout_count: 0,
  },
};
