import { Router } from "express";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { db } from "../db";
import { requireAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { writeAudit } from "../utils/audit";
import { isDeviceOnline } from "../utils/deviceStatus";
import { resolveClientScopes } from "../utils/scope";
import {
  adapterCatalog,
  adapterInfo,
  genericHttpAdapter,
  getDeviceAdapter,
  resolveDeviceAdapter,
} from "../services/deviceAdapters";
import type { DeviceCapabilities } from "../services/deviceAdapters";

const router = Router();
router.use(requireAuth);

const WRITE_ROLES = ["admin", "fleet_admin", "fleet_manager"];
const DEVICE_STATUSES = ["active", "inactive", "maintenance"] as const;

const capabilitiesSchema = z.object({
  has_fuel_rs232: z.boolean().optional(),
  has_can_j1939: z.boolean().optional(),
  has_ble_sensors: z.boolean().optional(),
  has_camera: z.boolean().optional(),
  dout_count: z.number().int().min(0).max(16).optional(),
});

const deviceBodySchema = z.object({
  deviceIdentifier: z.string().trim().min(1).max(64),
  vehicleId: z.string().trim().min(1).nullable().optional(),
  vendor: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(80).optional(),
  deviceModel: z.string().trim().max(120).optional(),
  protocol: z.string().trim().max(80).optional(),
  adapterKey: z.string().trim().min(1).max(80).optional(),
  status: z.enum(DEVICE_STATUSES).optional(),
  capabilities: capabilitiesSchema.optional(),
  firmwareVersion: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const deviceUpdateSchema = deviceBodySchema.partial();

function parseCapabilities(raw: string | null | undefined): DeviceCapabilities | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as DeviceCapabilities) : null;
  } catch {
    return null;
  }
}

function clean(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function deviceRow(id: string) {
  return db.prepare(`
    SELECT d.*, v.vehicle_number, v.registration_number
    FROM gps_devices d
    LEFT JOIN vehicles v ON v.id = d.vehicle_id
    WHERE d.id = ?
  `).get(id) as Record<string, unknown> | undefined;
}

function serializeDevice(row: Record<string, unknown>) {
  const adapter = resolveDeviceAdapter(row.adapter_key as string | null, row.device_type as string | null);
  return {
    ...row,
    capabilities: parseCapabilities(row.capabilities as string | null),
    online: isDeviceOnline(row.last_seen_at as string | null),
    adapter: adapterInfo(adapter),
  };
}

function canAccessDevice(device: Record<string, unknown>, scope: string[] | null): boolean {
  if (!scope) return true;
  return typeof device.client_id === "string" && scope.includes(device.client_id);
}

/** Points the vehicle at the device and releases any previous binding. */
function bindVehicle(deviceId: string, vehicleId: string | null, previousVehicleId: string | null) {
  if (previousVehicleId && previousVehicleId !== vehicleId) {
    db.prepare("UPDATE vehicles SET gps_device_id = NULL, updated_at = datetime('now') WHERE id = ? AND gps_device_id = ?")
      .run(previousVehicleId, deviceId);
  }

  if (!vehicleId) {
    db.prepare("UPDATE gps_devices SET vehicle_id = NULL, updated_at = datetime('now') WHERE id = ?").run(deviceId);
    return;
  }

  const vehicle = db.prepare("SELECT client_id FROM vehicles WHERE id = ?").get(vehicleId) as
    | { client_id: string | null }
    | undefined;
  if (!vehicle) return;

  db.prepare("UPDATE gps_devices SET vehicle_id = NULL, updated_at = datetime('now') WHERE vehicle_id = ? AND id != ?")
    .run(vehicleId, deviceId);
  db.prepare("UPDATE vehicles SET gps_device_id = NULL, updated_at = datetime('now') WHERE gps_device_id = ? AND id != ?")
    .run(deviceId, vehicleId);
  db.prepare(`
    UPDATE gps_devices
    SET vehicle_id = ?, client_id = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(vehicleId, vehicle.client_id, deviceId);
  db.prepare("UPDATE vehicles SET gps_device_id = ?, updated_at = datetime('now') WHERE id = ?")
    .run(deviceId, vehicleId);
}

/** GET /api/v1/device-inventory/adapters — supported integration adapters. */
router.get("/adapters", (_req, res) => {
  res.json({ data: adapterCatalog() });
});

/** GET /api/v1/device-inventory — all devices, optionally filtered. */
router.get("/", (req, res, next) => {
  try {
    const scope = resolveClientScopes(req.user);
    const { q, vendor, adapterKey, status, vehicleId } = req.query;
    let sql = `
      SELECT d.*, v.vehicle_number, v.registration_number
      FROM gps_devices d
      LEFT JOIN vehicles v ON v.id = d.vehicle_id
      WHERE 1=1
    `;
    const params: string[] = [];

    if (scope) {
      sql += ` AND d.client_id IN (${scope.map(() => "?").join(", ")})`;
      params.push(...scope);
    }
    if (typeof q === "string" && q.trim()) {
      const like = `%${q.trim()}%`;
      sql += ` AND (
        d.device_identifier LIKE ? OR d.vendor LIKE ? OR d.brand LIKE ? OR
        d.device_model LIKE ? OR v.vehicle_number LIKE ? OR v.registration_number LIKE ?
      )`;
      params.push(like, like, like, like, like, like);
    }
    if (typeof vendor === "string" && vendor.trim()) {
      sql += " AND d.vendor = ?";
      params.push(vendor.trim());
    }
    if (typeof adapterKey === "string" && adapterKey.trim()) {
      sql += " AND d.adapter_key = ?";
      params.push(adapterKey.trim());
    }
    if (typeof status === "string" && status.trim()) {
      sql += " AND d.status = ?";
      params.push(status.trim());
    }
    if (typeof vehicleId === "string" && vehicleId.trim()) {
      sql += " AND d.vehicle_id = ?";
      params.push(vehicleId.trim());
    }

    sql += " ORDER BY v.vehicle_number ASC, d.device_identifier ASC";
    const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
    res.json({ data: rows.map(serializeDevice) });
  } catch (e) {
    next(e);
  }
});

/** POST /api/v1/device-inventory — register a device of any vendor/model. */
router.post("/", requireRole(...WRITE_ROLES), (req, res, next) => {
  try {
    const parsed = deviceBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid device", details: parsed.error.flatten() });
    }
    const input = parsed.data;
    const adapter = input.adapterKey ? getDeviceAdapter(input.adapterKey) : genericHttpAdapter;
    if (!adapter) {
      return res.status(400).json({ error: `Unknown adapter '${input.adapterKey}'` });
    }

    const existing = db.prepare("SELECT id FROM gps_devices WHERE device_identifier = ?").get(input.deviceIdentifier) as
      | { id: string }
      | undefined;
    if (existing) {
      return res.status(409).json({ error: "A device with that identifier already exists", device_id: existing.id });
    }

    const vehicle = input.vehicleId
      ? (db.prepare("SELECT client_id FROM vehicles WHERE id = ?").get(input.vehicleId) as { client_id: string | null } | undefined)
      : undefined;
    if (input.vehicleId && !vehicle) {
      return res.status(400).json({ error: "Assigned vehicle not found" });
    }

    const id = uuid();
    const vendor = clean(input.vendor) ?? adapter.vendor;
    const brand = clean(input.brand) ?? vendor;
    const deviceModel = clean(input.deviceModel) ?? adapter.defaultModel;
    const protocol = clean(input.protocol) ?? adapter.protocol;
    const capabilities = input.capabilities ?? adapter.defaultCapabilities;

    db.prepare(`
      INSERT INTO gps_devices (
        id, vehicle_id, device_identifier, device_type, device_model,
        vendor, brand, protocol, adapter_key, capabilities, client_id,
        status, firmware_version, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.vehicleId ?? null,
      input.deviceIdentifier,
      adapter.transportType,
      deviceModel,
      vendor,
      brand,
      protocol,
      adapter.key,
      JSON.stringify(capabilities),
      vehicle?.client_id ?? null,
      input.status ?? "active",
      clean(input.firmwareVersion) ?? null,
      clean(input.notes) ?? null,
    );

    if (input.vehicleId) bindVehicle(id, input.vehicleId, null);

    writeAudit({
      userId: req.user!.id,
      action: "DEVICE_REGISTERED",
      entity: "gps_devices",
      entityId: id,
      newValue: { ...input, adapterKey: adapter.key, vendor, brand, deviceModel, protocol },
    });

    res.status(201).json({ data: serializeDevice(deviceRow(id)!) });
  } catch (e) {
    next(e);
  }
});

/** PUT /api/v1/device-inventory/:id — edit identity, adapter, capabilities or assignment. */
router.put("/:id", requireRole(...WRITE_ROLES), (req, res, next) => {
  try {
    const existing = deviceRow(req.params.id);
    if (!existing) return res.status(404).json({ error: "Device not found" });
    if (!canAccessDevice(existing, resolveClientScopes(req.user))) {
      return res.status(403).json({ error: "Forbidden: device is outside your client scope" });
    }

    const parsed = deviceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid device", details: parsed.error.flatten() });
    }
    const input = parsed.data;

    if (input.deviceIdentifier && input.deviceIdentifier !== existing.device_identifier) {
      const duplicate = db.prepare("SELECT id FROM gps_devices WHERE device_identifier = ? AND id != ?")
        .get(input.deviceIdentifier, req.params.id);
      if (duplicate) return res.status(409).json({ error: "A device with that identifier already exists" });
    }

    const adapter = input.adapterKey
      ? getDeviceAdapter(input.adapterKey)
      : resolveDeviceAdapter(existing.adapter_key as string | null, existing.device_type as string | null);
    if (!adapter) return res.status(400).json({ error: `Unknown adapter '${input.adapterKey}'` });

    const adapterChanged = adapter.key !== existing.adapter_key;
    const vendor = clean(input.vendor) ?? (adapterChanged ? adapter.vendor : (existing.vendor as string | null)) ?? adapter.vendor;
    const brand = clean(input.brand) ?? (adapterChanged ? adapter.vendor : (existing.brand as string | null)) ?? vendor;
    const deviceModel = clean(input.deviceModel) ??
      (adapterChanged ? adapter.defaultModel : (existing.device_model as string | null)) ?? adapter.defaultModel;
    const protocol = clean(input.protocol) ??
      (adapterChanged ? adapter.protocol : (existing.protocol as string | null)) ?? adapter.protocol;
    const capabilities = input.capabilities !== undefined
      ? JSON.stringify(input.capabilities)
      : adapterChanged
        ? JSON.stringify(adapter.defaultCapabilities)
        : (existing.capabilities as string | null) ?? JSON.stringify(adapter.defaultCapabilities);

    const vehicleId = input.vehicleId !== undefined ? input.vehicleId : (existing.vehicle_id as string | null);
    const previousVehicleId = existing.vehicle_id as string | null;
    const vehicle = vehicleId
      ? (db.prepare("SELECT client_id FROM vehicles WHERE id = ?").get(vehicleId) as { client_id: string | null } | undefined)
      : undefined;
    if (vehicleId && !vehicle) return res.status(400).json({ error: "Assigned vehicle not found" });

    db.prepare(`
      UPDATE gps_devices
      SET device_identifier = ?, device_type = ?, device_model = ?, vendor = ?, brand = ?,
          protocol = ?, adapter_key = ?, capabilities = ?, status = ?, firmware_version = ?,
          notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.deviceIdentifier ?? existing.device_identifier,
      adapter.transportType,
      deviceModel,
      vendor,
      brand,
      protocol,
      adapter.key,
      capabilities,
      input.status ?? existing.status,
      clean(input.firmwareVersion) ?? (existing.firmware_version as string | null) ?? null,
      clean(input.notes) ?? (existing.notes as string | null) ?? null,
      req.params.id,
    );

    bindVehicle(req.params.id, vehicleId, previousVehicleId);

    writeAudit({
      userId: req.user!.id,
      action: "DEVICE_UPDATED",
      entity: "gps_devices",
      entityId: req.params.id,
      previousValue: existing,
      newValue: { ...input, adapterKey: adapter.key, vendor, brand, deviceModel, protocol },
    });

    res.json({ data: serializeDevice(deviceRow(req.params.id)!) });
  } catch (e) {
    next(e);
  }
});

/** DELETE /api/v1/device-inventory/:id — only devices with no telemetry history. */
router.delete("/:id", requireRole(...WRITE_ROLES), (req, res, next) => {
  try {
    const existing = deviceRow(req.params.id);
    if (!existing) return res.status(404).json({ error: "Device not found" });
    if (!canAccessDevice(existing, resolveClientScopes(req.user))) {
      return res.status(403).json({ error: "Forbidden: device is outside your client scope" });
    }

    const imei = existing.device_identifier as string;
    const refs = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM gps_positions WHERE imei = ?) +
        (SELECT COUNT(*) FROM telemetry_records WHERE imei = ?) +
        (SELECT COUNT(*) FROM device_commands WHERE imei = ?) +
        (SELECT COUNT(*) FROM device_config_state WHERE imei = ?) +
        (SELECT COUNT(*) FROM device_media WHERE device_id = ?) +
        (SELECT COUNT(*) FROM telemetry_trips WHERE device_id = ?) AS count
    `).get(imei, imei, imei, imei, req.params.id, req.params.id) as { count: number };

    if (refs.count > 0) {
      return res.status(409).json({
        error: "Device has telemetry or command history; set its status to inactive instead of deleting it",
        references: refs.count,
      });
    }

    db.prepare("UPDATE vehicles SET gps_device_id = NULL, updated_at = datetime('now') WHERE gps_device_id = ?")
      .run(req.params.id);
    db.prepare("DELETE FROM gps_devices WHERE id = ?").run(req.params.id);

    writeAudit({
      userId: req.user!.id,
      action: "DEVICE_DELETED",
      entity: "gps_devices",
      entityId: req.params.id,
      previousValue: existing,
    });

    res.json({ message: "Device deleted" });
  } catch (e) {
    next(e);
  }
});

export default router;
