import { genericHttpAdapter } from "./genericHttp";
import { meshsatAdapter } from "./meshsat";
import { teltonikaAdapter } from "./teltonika";
import { adapterInfo, type DeviceAdapter, type DeviceAdapterInfo } from "./types";

export const DEFAULT_ADAPTER_KEY = genericHttpAdapter.key;

export const DEVICE_ADAPTERS: DeviceAdapter[] = [
  teltonikaAdapter,
  genericHttpAdapter,
  meshsatAdapter,
];

const BY_KEY = new Map(DEVICE_ADAPTERS.map((adapter) => [adapter.key, adapter]));

/** Returns an adapter by key, or undefined when the key is unknown. */
export function getDeviceAdapter(key: string | null | undefined): DeviceAdapter | undefined {
  return key ? BY_KEY.get(key) : undefined;
}

/** Maps the legacy `device_type` value onto an adapter for old rows. */
export function inferAdapterKey(deviceType: string | null | undefined): string {
  if (deviceType === "teltonika") return teltonikaAdapter.key;
  if (deviceType === "meshsat") return meshsatAdapter.key;
  return DEFAULT_ADAPTER_KEY;
}

/** Resolves an adapter key with a legacy device-type fallback. */
export function resolveDeviceAdapter(
  adapterKey: string | null | undefined,
  deviceType?: string | null
): DeviceAdapter {
  const explicit = getDeviceAdapter(adapterKey);
  if (explicit && explicit.key !== DEFAULT_ADAPTER_KEY) return explicit;

  // Rows created before adapter metadata existed carry the schema default
  // 'generic-http' even when their legacy transport is Teltonika/MeshSat.
  const inferred = getDeviceAdapter(inferAdapterKey(deviceType));
  return inferred ?? explicit ?? genericHttpAdapter;
}

export function adapterCatalog(): DeviceAdapterInfo[] {
  return DEVICE_ADAPTERS.map(adapterInfo);
}

export { adapterInfo, genericHttpAdapter };
export type { DeviceAdapter, DeviceAdapterInfo };
export type { DeviceCapabilities } from "./types";
