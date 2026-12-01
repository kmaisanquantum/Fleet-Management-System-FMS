import { FMB125_CAPABILITIES } from "../../db";
import type { DeviceAdapter } from "./types";

/** Teltonika Codec 12 devices managed through the MeshSat bridge. */
export const teltonikaAdapter: DeviceAdapter = {
  key: "teltonika-codec12",
  label: "Teltonika Codec 12",
  description: "Teltonika trackers configured remotely through the MeshSat Codec 12 bridge.",
  vendor: "Teltonika",
  protocol: "teltonika-codec12",
  transportType: "teltonika",
  defaultModel: "FMB125",
  supportsConfiguration: true,
  supportsCommands: true,
  defaultCapabilities: FMB125_CAPABILITIES,
};
