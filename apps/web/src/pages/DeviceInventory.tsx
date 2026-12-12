import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import {
  deviceInventoryApi,
  DeviceInventoryInput,
  DeviceInventoryItem,
  DeviceMapMarker,
} from "../api/deviceInventory";
import type { DeviceAdapterInfo, DeviceCapabilities } from "../api/telemetry";
import DeviceInventoryMap from "../components/DeviceInventoryMap";
import { useAuth } from "../context/AuthContext";
import type { Vehicle } from "../types";

const WRITE_ROLES = new Set(["admin", "fleet_admin", "fleet_manager"]);

const STATUS_STYLES: Record<DeviceInventoryItem["status"], string> = {
  active: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  inactive: "bg-base-700 text-ink-300 border-base-600",
  maintenance: "bg-amber-400/10 text-brand border-brand/30",
};

interface FormState {
  deviceIdentifier: string;
  vehicleId: string;
  vendor: string;
  brand: string;
  deviceModel: string;
  protocol: string;
  adapterKey: string;
  status: DeviceInventoryItem["status"];
  firmwareVersion: string;
  notes: string;
  capabilities: DeviceCapabilities;
}

const EMPTY_CAPABILITIES: DeviceCapabilities = {
  has_fuel_rs232: false,
  has_can_j1939: false,
  has_ble_sensors: false,
  has_camera: false,
  dout_count: 0,
};

function emptyForm(adapter?: DeviceAdapterInfo): FormState {
  return {
    deviceIdentifier: "",
    vehicleId: "",
    vendor: adapter?.vendor ?? "",
    brand: adapter?.vendor ?? "",
    deviceModel: adapter?.default_model ?? "",
    protocol: adapter?.protocol ?? "",
    adapterKey: adapter?.key ?? "generic-http",
    status: "active",
    firmwareVersion: "",
    notes: "",
    capabilities: adapter?.default_capabilities ?? EMPTY_CAPABILITIES,
  };
}

function fmtDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value.replace(" ", "T") + "Z").toLocaleString();
}

export default function DeviceInventory() {
  const { user } = useAuth();
  const canWrite = !!user && WRITE_ROLES.has(user.role);
  const [devices, setDevices] = useState<DeviceInventoryItem[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [adapters, setAdapters] = useState<DeviceAdapterInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [adapterFilter, setAdapterFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [mapDevices, setMapDevices] = useState<DeviceMapMarker[]>([]);
  const [mapUpdatedAt, setMapUpdatedAt] = useState<Date | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const autoSyncedRef = useRef(false);

  const load = () => {
    return Promise.all([
      deviceInventoryApi.list(),
      deviceInventoryApi.adapters(),
      deviceInventoryApi.map(),
      api.get<{ data: Vehicle[] }>("/vehicles"),
    ])
      .then(([deviceRes, adapterRes, mapRes, vehicleRes]) => {
        setDevices(deviceRes.data || []);
        setAdapters(adapterRes.data || []);
        setMapDevices(mapRes.data || []);
        setMapUpdatedAt(new Date());
        setVehicles(vehicleRes.data || []);
        setError(null);
        setMapError(null);
      })
      .catch((err: any) => setError(err.message || "Failed to load device inventory"))
      .finally(() => {
        setLoading(false);
        setMapLoading(false);
      });
  };

  useEffect(() => {
    void load();
  }, []);

  const syncPositions = () => {
    setMapLoading(true);
    deviceInventoryApi
      .map()
      .then((res) => {
        setMapDevices(res.data || []);
        setMapUpdatedAt(new Date());
        setMapError(null);
      })
      .catch((err: any) => setMapError(err.message || "Failed to sync device positions"))
      .finally(() => setMapLoading(false));
  };

  // Keep the inventory map in step with trackers as they report, without a reload.
  useEffect(() => {
    const id = window.setInterval(syncPositions, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const syncDevices = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await deviceInventoryApi.sync();
      const { discovered, updated, meshSatDevices } = res.data;
      const meshSatNote = meshSatDevices ? `, ${meshSatDevices} on the MeshSat map` : "";
      setNotice(`Sync complete: ${discovered} new device${discovered === 1 ? "" : "s"}, ${updated} refreshed${meshSatNote}.`);
      await load();
    } catch (err: any) {
      setError(err.message || "Failed to sync devices");
    } finally {
      setSyncing(false);
    }
  };

  // Import trackers that have already reported telemetry when an operator first
  // opens the page, so manual and synced registrations share one table.
  useEffect(() => {
    if (!canWrite || autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    deviceInventoryApi
      .sync()
      .then((res) => {
        const { discovered, updated } = res.data;
        if (discovered || updated) {
          setNotice(`Synced ${discovered} new device${discovered === 1 ? "" : "s"}, refreshed ${updated}.`);
        }
      })
      .catch(() => {})
      .finally(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canWrite]);

  const locateDevice = (device: DeviceInventoryItem) => {
    setSelectedMapId(device.id);
    mapSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const selectedMapDevice = useMemo(
    () => mapDevices.find((device) => device.id === selectedMapId) ?? null,
    [mapDevices, selectedMapId]
  );

  const liveMapHref = selectedMapDevice
    ? `/live-map?imei=${encodeURIComponent(selectedMapDevice.device_identifier)}${
        selectedMapDevice.vehicle_id ? `&vehicle=${encodeURIComponent(selectedMapDevice.vehicle_id)}` : ""
      }`
    : "/live-map";

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return devices.filter((device) => {
      if (statusFilter && device.status !== statusFilter) return false;
      if (adapterFilter && device.adapter_key !== adapterFilter) return false;
      if (sourceFilter && (device.registration_source ?? "manual") !== sourceFilter) return false;
      if (!needle) return true;
      return [
        device.device_identifier,
        device.vendor,
        device.brand,
        device.device_model,
        device.vehicle_number,
        device.registration_number,
        device.adapter?.label,
      ].some((value) => (value ?? "").toLowerCase().includes(needle));
    });
  }, [devices, query, statusFilter, adapterFilter, sourceFilter]);

  const stats = useMemo(
    () => ({
      total: devices.length,
      online: devices.filter((device) => device.online).length,
      unassigned: devices.filter((device) => !device.vehicle_id).length,
      manual: devices.filter((device) => (device.registration_source ?? "manual") !== "sync").length,
      synced: devices.filter((device) => device.registration_source === "sync").length,
    }),
    [devices]
  );

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm(adapters.find((adapter) => adapter.key === "generic-http") ?? adapters[0]));
    setError(null);
    setNotice(null);
    setShowModal(true);
  };

  useEffect(() => {
    if (loading || searchParams.get("new") !== "1") return;
    openCreate();
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, searchParams, setSearchParams]);

  const openEdit = (device: DeviceInventoryItem) => {
    setEditingId(device.id);
    setForm({
      deviceIdentifier: device.device_identifier,
      vehicleId: device.vehicle_id ?? "",
      vendor: device.vendor ?? "",
      brand: device.brand ?? "",
      deviceModel: device.device_model ?? "",
      protocol: device.protocol ?? "",
      adapterKey: device.adapter_key ?? device.adapter?.key ?? "generic-http",
      status: device.status,
      firmwareVersion: device.firmware_version ?? "",
      notes: device.notes ?? "",
      capabilities: { ...EMPTY_CAPABILITIES, ...(device.capabilities ?? {}) },
    });
    setError(null);
    setNotice(null);
    setShowModal(true);
  };

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const setCapability = <K extends keyof DeviceCapabilities>(key: K, value: DeviceCapabilities[K]) => {
    setForm((current) => ({ ...current, capabilities: { ...current.capabilities, [key]: value } }));
  };

  const selectAdapter = (key: string) => {
    const adapter = adapters.find((item) => item.key === key);
    setForm((current) => ({
      ...current,
      adapterKey: key,
      vendor: current.vendor || adapter?.vendor || "",
      brand: current.brand || adapter?.vendor || "",
      deviceModel: current.deviceModel || adapter?.default_model || "",
      protocol: current.protocol || adapter?.protocol || "",
      capabilities: current.capabilities ?? adapter?.default_capabilities ?? EMPTY_CAPABILITIES,
    }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    const body: DeviceInventoryInput = {
      deviceIdentifier: form.deviceIdentifier.trim(),
      vehicleId: form.vehicleId || null,
      vendor: form.vendor.trim(),
      brand: form.brand.trim(),
      deviceModel: form.deviceModel.trim(),
      protocol: form.protocol.trim(),
      adapterKey: form.adapterKey,
      status: form.status,
      firmwareVersion: form.firmwareVersion.trim(),
      notes: form.notes.trim(),
      capabilities: form.capabilities,
    };
    try {
      if (editingId) {
        await deviceInventoryApi.update(editingId, body);
        setNotice("Device updated.");
      } else {
        await deviceInventoryApi.create(body);
        setNotice("Device registered.");
      }
      setShowModal(false);
      load();
    } catch (err: any) {
      setError(err.message || "Failed to save device");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (device: DeviceInventoryItem) => {
    if (!window.confirm(`Delete device ${device.device_identifier}?`)) return;
    setError(null);
    setNotice(null);
    try {
      await deviceInventoryApi.remove(device.id);
      setNotice("Device deleted.");
      load();
    } catch (err: any) {
      setError(err.message || "Failed to delete device");
    }
  };

  if (loading) return <div className="p-8 text-ink-400">Loading device inventory…</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-widest text-brand/80 font-semibold">Device Management</div>
          <h1 className="text-2xl font-bold text-ink-100">Device Inventory</h1>
          <p className="text-sm text-ink-400 mt-1 max-w-3xl">
            Register and manage trackers and endpoint monitors from any vendor. The adapter controls which
            configuration and command features are available for each device.
          </p>
        </div>
        {canWrite && (
          <div className="flex items-center gap-2 self-start lg:self-auto">
            <button onClick={syncDevices} disabled={syncing} className="btn-secondary text-xs px-4 py-2">
              {syncing ? "Syncing…" : "Sync devices"}
            </button>
            <button onClick={openCreate} className="btn-primary text-xs px-4 py-2">
              Register Device
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-signal-red/10 text-signal-red text-sm">{error}</div>}
      {notice && <div className="p-3 rounded-lg bg-emerald-500/10 text-emerald-400 text-sm">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: "All devices", value: stats.total },
          { label: "Online", value: stats.online },
          { label: "Unassigned", value: stats.unassigned },
          { label: "Manual", value: stats.manual },
          { label: "Synced", value: stats.synced },
        ].map((item) => (
          <div key={item.label} className="panel p-4">
            <div className="text-[11px] uppercase tracking-wide text-ink-500">{item.label}</div>
            <div className="text-2xl font-bold text-ink-100 mt-1">{item.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-4">
      <div ref={mapSectionRef} className="panel p-4 space-y-3 order-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-ink-100">Device Map</h2>
            <p className="text-[11px] text-ink-500 mt-1">
              Manual and synced trackers with a GPS fix
              {mapUpdatedAt ? ` · updated ${mapUpdatedAt.toLocaleTimeString("en-AU", { hour12: false })}` : ""}
              {" · auto-refresh 30s"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link to={liveMapHref} className="btn-secondary text-xs px-3 py-1.5">
              Open live map
            </Link>
            <button onClick={syncDevices} disabled={syncing} className="btn-primary text-xs px-3 py-1.5">
              {syncing ? "Syncing…" : "Sync devices"}
            </button>
          </div>
        </div>
        {mapError && <div className="p-2 rounded-lg bg-signal-red/10 text-signal-red text-xs">{mapError}</div>}
        <DeviceInventoryMap
          devices={mapDevices}
          selectedId={selectedMapId}
          onSelect={setSelectedMapId}
          loading={mapLoading}
        />
      </div>

      <div className="panel p-4 space-y-3 order-1">
        <div className="flex flex-col lg:flex-row gap-3">
          <input
            className="input flex-1"
            placeholder="Search IMEI, vendor, model, vehicle or registration…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select className="input lg:w-48" value={adapterFilter} onChange={(event) => setAdapterFilter(event.target.value)}>
            <option value="">All adapters</option>
            {adapters.map((adapter) => (
              <option key={adapter.key} value={adapter.key}>{adapter.label}</option>
            ))}
          </select>
          <select className="input lg:w-36" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="maintenance">Maintenance</option>
          </select>
          <select className="input lg:w-36" value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
            <option value="">All sources</option>
            <option value="manual">Manual</option>
            <option value="sync">Synced</option>
          </select>
        </div>

        {devices.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand/30 bg-brand/10 p-3 text-xs text-ink-300">
            <span>No devices in the inventory yet. Import trackers that have already reported telemetry.</span>
            {canWrite && (
              <button onClick={syncDevices} disabled={syncing} className="btn-primary text-xs px-3 py-1.5">
                {syncing ? "Syncing…" : "Sync devices"}
              </button>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-ink-500 border-b border-base-700">
                <th className="px-3 py-2">Device</th>
                <th className="px-3 py-2">Hardware</th>
                <th className="px-3 py-2">Adapter</th>
                <th className="px-3 py-2">Vehicle</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Last seen</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-base-800">
              {filtered.map((device) => (
                <tr key={device.id} className="hover:bg-base-900/60">
                  <td className="px-3 py-3">
                    <div className="font-mono text-xs text-ink-100">{device.device_identifier}</div>
                    <div className="text-[11px] text-ink-500">{device.online ? "Online" : "Offline"}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="text-ink-200">{device.vendor || "—"}</div>
                    <div className="text-[11px] text-ink-500">{[device.brand, device.device_model].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-3 py-3">
                    <span className="text-xs text-ink-200">{device.adapter?.label ?? device.adapter_key ?? "—"}</span>
                    <div className="text-[11px] text-ink-500">
                      {device.adapter?.supports_configuration ? "Configuration + commands" : "Monitoring only"}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {device.vehicle_id ? (
                      <Link to={`/vehicles/${device.vehicle_id}`} className="text-brand hover:text-brand-strong text-xs">
                        {device.vehicle_number || "Assigned"}
                        {device.registration_number ? <span className="block text-[11px] text-ink-500">{device.registration_number}</span> : null}
                      </Link>
                    ) : (
                      <span className="text-xs text-ink-500">Unassigned</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`px-2 py-0.5 text-[11px] rounded border ${
                        device.registration_source === "sync"
                          ? "bg-sky-500/10 text-sky-300 border-sky-500/30"
                          : "bg-base-700 text-ink-300 border-base-600"
                      }`}
                    >
                      {device.registration_source === "sync" ? "Synced" : "Manual"}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`px-2 py-0.5 text-[11px] rounded border ${STATUS_STYLES[device.status]}`}>
                      {device.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-400">{fmtDate(device.last_seen_at)}</td>
                  <td className="px-3 py-3">
                    {device.position ? (
                      <>
                        <div className="font-mono text-[11px] text-ink-200">
                          {device.position.lat.toFixed(5)}, {device.position.lon.toFixed(5)}
                        </div>
                        <div className="text-[11px] text-ink-500">Fix {fmtDate(device.position.recorded_at)}</div>
                      </>
                    ) : (
                      <span className="text-xs text-ink-500">No GPS fix</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {device.position && (
                        <button onClick={() => locateDevice(device)} className="text-xs text-sky-400 hover:text-sky-300">
                          Map
                        </button>
                      )}
                      {device.vehicle_id && (
                        <Link to={`/telemetry/device/${encodeURIComponent(device.device_identifier)}`} className="text-xs text-sky-400 hover:text-sky-300">
                          Telemetry
                        </Link>
                      )}
                      {device.adapter?.supports_configuration && (
                        <Link to={`/device-configurator/${encodeURIComponent(device.device_identifier)}`} className="text-xs text-brand hover:text-brand-strong">
                          Configure
                        </Link>
                      )}
                      {canWrite && (
                        <button onClick={() => openEdit(device)} className="text-xs text-brand hover:text-brand-strong">Edit</button>
                      )}
                      {canWrite && (
                        <button onClick={() => handleDelete(device)} className="text-xs text-rose-400 hover:text-rose-300">Delete</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-ink-500">
                    No devices match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form onSubmit={handleSubmit} className="panel w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-ink-100">{editingId ? "Edit Device" : "Register Device"}</h2>
                <p className="text-xs text-ink-500 mt-1">
                  The adapter determines which remote configuration and command features are available.
                </p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="text-ink-500 hover:text-ink-100 text-xl">×</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="label">Device ID / IMEI / Serial</label>
                <input
                  className="input font-mono"
                  value={form.deviceIdentifier}
                  onChange={(event) => setField("deviceIdentifier", event.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label">Adapter</label>
                <select className="input" value={form.adapterKey} onChange={(event) => selectAdapter(event.target.value)}>
                  {adapters.map((adapter) => (
                    <option key={adapter.key} value={adapter.key}>{adapter.label}</option>
                  ))}
                </select>
                <p className="text-[11px] text-ink-500 mt-1">
                  {adapters.find((adapter) => adapter.key === form.adapterKey)?.description}
                </p>
              </div>
              <div>
                <label className="label">Vendor</label>
                <input className="input" value={form.vendor} onChange={(event) => setField("vendor", event.target.value)} placeholder="e.g. Queclink" />
              </div>
              <div>
                <label className="label">Brand</label>
                <input className="input" value={form.brand} onChange={(event) => setField("brand", event.target.value)} placeholder="e.g. Queclink" />
              </div>
              <div>
                <label className="label">Model</label>
                <input className="input" value={form.deviceModel} onChange={(event) => setField("deviceModel", event.target.value)} placeholder="e.g. GV75" />
              </div>
              <div>
                <label className="label">Protocol</label>
                <input className="input font-mono" value={form.protocol} onChange={(event) => setField("protocol", event.target.value)} placeholder="e.g. http-json" />
              </div>
              <div>
                <label className="label">Assigned Vehicle</label>
                <select className="input" value={form.vehicleId} onChange={(event) => setField("vehicleId", event.target.value)}>
                  <option value="">Unassigned</option>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.vehicle_number} · {vehicle.registration_number}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Status</label>
                <select className="input" value={form.status} onChange={(event) => setField("status", event.target.value as FormState["status"])}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </div>
              <div>
                <label className="label">Firmware Version</label>
                <input className="input font-mono" value={form.firmwareVersion} onChange={(event) => setField("firmwareVersion", event.target.value)} />
              </div>
            </div>

            <div className="border-t border-base-700 pt-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-300">Hardware Capabilities</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                {[
                  ["has_fuel_rs232", "Fuel sensor (RS232)"],
                  ["has_can_j1939", "CAN / J1939"],
                  ["has_ble_sensors", "BLE sensors"],
                  ["has_camera", "Camera"],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-ink-300">
                    <input
                      type="checkbox"
                      checked={Boolean(form.capabilities[key as keyof DeviceCapabilities])}
                      onChange={(event) => setCapability(key as keyof DeviceCapabilities, event.target.checked)}
                    />
                    {label}
                  </label>
                ))}
                <div>
                  <label className="label">Digital outputs</label>
                  <input
                    type="number"
                    min={0}
                    max={16}
                    className="input"
                    value={form.capabilities.dout_count ?? 0}
                    onChange={(event) => setCapability("dout_count", Number(event.target.value))}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="label">Notes</label>
              <textarea
                className="input min-h-[72px]"
                value={form.notes}
                onChange={(event) => setField("notes", event.target.value)}
                placeholder="Installation notes, SIM number, depot, etc."
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setShowModal(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={saving || !form.deviceIdentifier.trim() || !form.adapterKey}>
                {saving ? "Saving…" : editingId ? "Save Changes" : "Register Device"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
