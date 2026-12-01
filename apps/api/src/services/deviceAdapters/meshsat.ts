import type { DeviceAdapter } from "./types";

/** Legacy MeshSat JSON devices. Kept separate so they do not inherit Teltonika config/commands. */
export const meshsatAdapter: DeviceAdapter = {
  key: "meshsat-json",
  label: "MeshSat JSON",
  description: "Legacy MeshSat telemetry devices; monitoring only in this workspace.",
  vendor: "MeshSat",
  protocol: "meshsat-json",
  transportType: "meshsat",
  defaultModel: "MeshSat tracker",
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
