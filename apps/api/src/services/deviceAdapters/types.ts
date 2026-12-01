/** Hardware capability flags stored as JSON on `gps_devices.capabilities`. */
export interface DeviceCapabilities {
  has_fuel_rs232?: boolean;
  has_can_j1939?: boolean;
  has_ble_sensors?: boolean;
  has_camera?: boolean;
  dout_count?: number;
}

/**
 * Canonical telemetry shape every adapter should produce. The current ingest
 * routes already accept most of these fields directly; this contract is the
 * target for vendor-specific decoders.
 */
export interface CanonicalTelemetry {
  imei: string;
  timestamp: string;
  lat: number;
  lon: number;
  speed_kmh?: number | null;
  heading?: number | null;
  sats?: number | null;
  ignition?: boolean | number | null;
  odometer_km?: number | null;
  fuel_liters?: number | null;
  ext_voltage_v?: number | null;
  driver_tag_id?: string | null;
  io?: Record<string, number>;
  raw?: unknown;
}

/**
 * A vendor/protocol adapter. Only metadata is required today; decode/encode
 * hooks are optional so a new vendor can be onboarded incrementally.
 */
export interface DeviceAdapter {
  key: string;
  label: string;
  description: string;
  /** Hardware vendor shown by default when registering a device. */
  vendor: string;
  /** Protocol/transport identifier, e.g. teltonika-codec12 or http-json. */
  protocol: string;
  /** Legacy `gps_devices.device_type` value kept for existing queries. */
  transportType: string;
  /** Model suggested when the operator has not entered one. */
  defaultModel: string;
  supportsConfiguration: boolean;
  supportsCommands: boolean;
  defaultCapabilities: DeviceCapabilities;
  normalizeTelemetry?: (payload: Record<string, unknown>) => CanonicalTelemetry;
  buildCommand?: (action: string, params: Record<string, unknown>) => string | null;
}

/** Safe adapter metadata for API responses (no executable hooks). */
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

export function adapterInfo(adapter: DeviceAdapter): DeviceAdapterInfo {
  return {
    key: adapter.key,
    label: adapter.label,
    description: adapter.description,
    vendor: adapter.vendor,
    protocol: adapter.protocol,
    transport_type: adapter.transportType,
    default_model: adapter.defaultModel,
    supports_configuration: adapter.supportsConfiguration,
    supports_commands: adapter.supportsCommands,
    default_capabilities: adapter.defaultCapabilities,
  };
}
