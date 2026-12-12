import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "http";
import { v4 as uuid } from "uuid";
import { db, initSchema } from "../db";
import { AuthUser, signAccessToken } from "../middleware/auth";
import deviceInventoryRouter, { parseMeshSatMapDevices } from "./deviceInventory";

let server: Server;
let baseUrl: string;
let token: string;
let suffix: string;
let vehicleId: string;

async function request(method: string, path: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  return { status: res.status, body: data };
}

describe("Device inventory", () => {
  beforeAll(async () => {
    initSchema();
    suffix = uuid().substring(0, 8);

    const roleId = uuid();
    db.prepare("INSERT OR IGNORE INTO roles (id, name, description) VALUES (?, 'admin', ?)").run(roleId, "Admin");
    const role = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get() as { id: string };
    const userId = uuid();
    db.prepare(
      "INSERT INTO users (id, email, password_hash, full_name, role_id, status) VALUES (?, ?, 'hash', 'Inventory Admin', ?, 'active')",
    ).run(userId, `inventory_${suffix}@dspng.tech`, role.id);
    const user: AuthUser = { id: userId, email: "inventory@test", roleName: "admin", airportId: null, clientIds: [] };
    token = signAccessToken(user);

    vehicleId = uuid();
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, year, vehicle_type, fuel_type)
      VALUES (?, ?, ?, 'Toyota', 'Hilux', 2024, 'Utility', 'Diesel')
    `).run(vehicleId, `INV-V-${suffix}`, `INV-R-${suffix}`);

    const app = express();
    app.use(express.json());
    app.use("/api/v1/device-inventory", deviceInventoryRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}/api/v1/device-inventory`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("lists supported adapters", async () => {
    const { status, body } = await request("GET", "/adapters");
    expect(status).toBe(200);
    expect(body.data.map((adapter: any) => adapter.key)).toContain("generic-http");
    expect(body.data.map((adapter: any) => adapter.key)).toContain("teltonika-codec12");
  });

  it("registers a device from a non-Teltonika vendor and binds it to a vehicle", async () => {
    const identifier = `QCL-${suffix}`;
    const { status, body } = await request("POST", "", {
      deviceIdentifier: identifier,
      vehicleId,
      vendor: "Queclink",
      brand: "Queclink",
      deviceModel: "GV75",
      protocol: "http-json",
      adapterKey: "generic-http",
      capabilities: { has_fuel_rs232: false, dout_count: 1 },
    });

    expect(status).toBe(201);
    expect(body.data.device_identifier).toBe(identifier);
    expect(body.data.vendor).toBe("Queclink");
    expect(body.data.device_model).toBe("GV75");
    expect(body.data.adapter_key).toBe("generic-http");
    expect(body.data.adapter.supports_configuration).toBe(false);
    expect(body.data.vehicle_id).toBe(vehicleId);

    const vehicle = db.prepare("SELECT gps_device_id FROM vehicles WHERE id = ?").get(vehicleId) as { gps_device_id: string };
    expect(vehicle.gps_device_id).toBe(body.data.id);

    const listed = await request("GET", `?q=${encodeURIComponent(identifier)}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0].adapter.label).toContain("Generic");
  });

  it("rejects duplicate identifiers", async () => {
    const identifier = `DUP-${suffix}`;
    const first = await request("POST", "", { deviceIdentifier: identifier, adapterKey: "generic-http" });
    expect(first.status).toBe(201);
    const second = await request("POST", "", { deviceIdentifier: identifier, adapterKey: "generic-http" });
    expect(second.status).toBe(409);
  });

  it("updates vendor identity and clears the vehicle binding", async () => {
    const identifier = `UPD-${suffix}`;
    const created = await request("POST", "", { deviceIdentifier: identifier, vehicleId, adapterKey: "generic-http" });
    expect(created.status).toBe(201);

    const updated = await request("PUT", `/${created.body.data.id}`, {
      vendor: "Digital Matter",
      brand: "Oyster",
      deviceModel: "Oyster3",
      vehicleId: null,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.vendor).toBe("Digital Matter");
    expect(updated.body.data.brand).toBe("Oyster");
    expect(updated.body.data.device_model).toBe("Oyster3");
    expect(updated.body.data.vehicle_id).toBeNull();
  });

  it("syncs the latest GPS fix into the inventory row and device map", async () => {
    const identifier = `MAP-${suffix}`;
    const created = await request("POST", "", { deviceIdentifier: identifier, vehicleId, adapterKey: "generic-http" });
    expect(created.status).toBe(201);

    db.prepare(`
      INSERT INTO gps_positions (id, vehicle_id, lat, lon, speed, heading, ignition, source, recorded_at, imei)
      VALUES (?, ?, -9.4438, 147.1803, 42, 90, 1, 'telemetry', datetime('now'), ?)
    `).run(uuid(), vehicleId, identifier);

    const listed = await request("GET", `?q=${encodeURIComponent(identifier)}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data[0].position).toMatchObject({ lat: -9.4438, lon: 147.1803, speed: 42 });

    const map = await request("GET", "/map");
    expect(map.status).toBe(200);
    const marker = map.body.data.find((device: any) => device.device_identifier === identifier);
    expect(marker).toBeTruthy();
    expect(marker.lat).toBe(-9.4438);
    expect(marker.lon).toBe(147.1803);
  });

  it("maps unassigned devices that have reported a position", async () => {
    const identifier = `UNASSIGNED-${suffix}`;
    const created = await request("POST", "", { deviceIdentifier: identifier, adapterKey: "generic-http" });
    expect(created.status).toBe(201);
    expect(created.body.data.vehicle_id).toBeNull();

    // A tracker can report a fix before an operator binds it to a vehicle; the
    // position row still carries a vehicle_id because the column is NOT NULL.
    db.prepare(`
      INSERT INTO gps_positions (id, vehicle_id, lat, lon, speed, source, recorded_at, imei)
      VALUES (?, ?, -9.5, 147.2, 0, 'telemetry', datetime('now'), ?)
    `).run(uuid(), vehicleId, identifier);

    const map = await request("GET", "/map");
    const marker = map.body.data.find((device: any) => device.device_identifier === identifier);
    expect(marker).toBeTruthy();
    expect(marker.vehicle_id).toBeNull();
    expect(marker.lat).toBe(-9.5);
  });

  it("imports devices discovered in telemetry and exposes their latest fix", async () => {
    const identifier = `SYNC-${suffix}`;
    db.prepare(`
      INSERT INTO telemetry_records (id, imei, vehicle_id, recorded_at, lat, lon, speed_kmh, heading, ignition)
      VALUES (?, ?, ?, '2026-04-01 10:00:00', -9.48, 147.15, 33, 180, 1)
    `).run(uuid(), identifier, vehicleId);

    const sync = await request("POST", "/sync");
    expect(sync.status).toBe(200);
    expect(sync.body.data.discovered).toBeGreaterThanOrEqual(1);

    const listed = await request("GET", `?q=${encodeURIComponent(identifier)}`);
    const device = listed.body.data.find((row: any) => row.device_identifier === identifier);
    expect(device).toBeTruthy();
    expect(device.registration_source).toBe("sync");
    expect(device.vehicle_id).toBe(vehicleId);
    expect(device.adapter_key).toBe("teltonika-codec12");
    expect(device.position).toMatchObject({ lat: -9.48, lon: 147.15, speed: 33 });

    const map = await request("GET", "/map");
    const marker = map.body.data.find((row: any) => row.device_identifier === identifier);
    expect(marker).toBeTruthy();
    expect(marker.registration_source).toBe("sync");
    expect(marker.lat).toBeCloseTo(-9.48);

    const countBefore = (db.prepare("SELECT COUNT(*) AS c FROM gps_devices WHERE device_identifier = ?").get(identifier) as any).c;
    await request("POST", "/sync");
    const countAfter = (db.prepare("SELECT COUNT(*) AS c FROM gps_devices WHERE device_identifier = ?").get(identifier) as any).c;
    expect(countAfter).toBe(countBefore);
  });

  it("does not modify manually registered devices during sync", async () => {
    const identifier = `MANUAL-${suffix}`;
    const created = await request("POST", "", { deviceIdentifier: identifier, vehicleId, adapterKey: "generic-http" });
    expect(created.status).toBe(201);

    db.prepare(`
      INSERT INTO telemetry_records (id, imei, vehicle_id, recorded_at, lat, lon)
      VALUES (?, ?, ?, '2026-04-01 11:00:00', -9.51, 147.21)
    `).run(uuid(), identifier, vehicleId);

    await request("POST", "/sync");
    const row = db
      .prepare("SELECT registration_source, adapter_key, vehicle_id FROM gps_devices WHERE device_identifier = ?")
      .get(identifier) as { registration_source: string; adapter_key: string; vehicle_id: string };
    expect(row.registration_source).toBe("manual");
    expect(row.adapter_key).toBe("generic-http");
    expect(row.vehicle_id).toBe(vehicleId);
  });

  it("backfills the IMEI on legacy positions and maps the bound device", async () => {
    const vehicle = uuid();
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, year, vehicle_type, fuel_type)
      VALUES (?, ?, ?, 'Toyota', 'Hilux', 2024, 'Utility', 'Diesel')
    `).run(vehicle, `SYNCV-${suffix}`, `SYNCR-${suffix}`);

    const identifier = `BACKFILL-${suffix}`;
    db.prepare(`
      INSERT INTO gps_devices (id, vehicle_id, device_identifier, device_type, adapter_key, status)
      VALUES (?, ?, ?, 'generic', 'generic-http', 'active')
    `).run(uuid(), vehicle, identifier);

    db.prepare(`
      INSERT INTO gps_positions (id, vehicle_id, lat, lon, speed, source, recorded_at)
      VALUES (?, ?, -9.6, 147.3, 0, 'telemetry', '2026-04-01 09:00:00')
    `).run(uuid(), vehicle);

    await request("POST", "/sync");

    const position = db.prepare("SELECT imei FROM gps_positions WHERE vehicle_id = ? AND lat = -9.6").get(vehicle) as { imei: string };
    expect(position.imei).toBe(identifier);

    const listed = await request("GET", `?q=${encodeURIComponent(identifier)}`);
    expect(listed.body.data[0].position).toMatchObject({ lat: -9.6, lon: 147.3 });
  });

  it("filters the inventory by registration source", async () => {
    const syncOnly = await request("GET", "/?source=sync");
    expect(syncOnly.status).toBe(200);
    expect(syncOnly.body.data.length).toBeGreaterThan(0);
    expect(syncOnly.body.data.every((row: any) => row.registration_source === "sync")).toBe(true);

    const manualOnly = await request("GET", "/?source=manual");
    expect(manualOnly.status).toBe(200);
    expect(manualOnly.body.data.length).toBeGreaterThan(0);
    expect(manualOnly.body.data.every((row: any) => row.registration_source === "manual")).toBe(true);
  });

  it("parses MeshSat map positions and rejects malformed rows", () => {
    expect(
      parseMeshSatMapDevices({
        devices: [
          { imei: " 123 ", label: " FMB125 #1 ", lat: -9.47, lon: 147.17, sats: 4 },
          { imei: "", lat: -9.4, lon: 147.1 },
          { imei: "456", lat: "bad", lon: 147.1 },
        ],
      })
    ).toEqual([{ imei: "123", label: "FMB125 #1", lat: -9.47, lon: 147.17, sats: 4 }]);
    expect(parseMeshSatMapDevices({ positions: null })).toEqual([]);
  });

  it("imports devices plotted on the MeshSat map", async () => {
    const identifier = `MESHSAT-${suffix}`;
    const previousAuth = process.env.MESHSAT_MAP_AUTH;
    process.env.MESHSAT_MAP_AUTH = "user:pass";
    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/fmb125/api/pos")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              devices: [{ imei: identifier, label: "FMB125 #1", lat: -9.47, lon: 147.17, sats: 4 }],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      return originalFetch(input as Parameters<typeof originalFetch>[0], init);
    });

    try {
      const sync = await request("POST", "/sync");
      expect(sync.status).toBe(200);
      expect(sync.body.data.meshSatDevices).toBeGreaterThanOrEqual(1);

      const listed = await request("GET", `?q=${encodeURIComponent(identifier)}`);
      const device = listed.body.data.find((row: any) => row.device_identifier === identifier);
      expect(device).toBeTruthy();
      expect(device.registration_source).toBe("sync");
      expect(device.vehicle_id).toBeNull();
      expect(device.position).toMatchObject({ lat: -9.47, lon: 147.17 });

      const map = await request("GET", "/map");
      const marker = map.body.data.find((row: any) => row.device_identifier === identifier);
      expect(marker).toBeTruthy();
      expect(marker.lat).toBeCloseTo(-9.47);
      expect(marker.lon).toBeCloseTo(147.17);
    } finally {
      fetchSpy.mockRestore();
      if (previousAuth === undefined) delete process.env.MESHSAT_MAP_AUTH;
      else process.env.MESHSAT_MAP_AUTH = previousAuth;
    }
  });

  it("deletes a device without telemetry history", async () => {
    const identifier = `DEL-${suffix}`;
    const created = await request("POST", "", { deviceIdentifier: identifier, adapterKey: "generic-http" });
    expect(created.status).toBe(201);

    const deleted = await request("DELETE", `/${created.body.data.id}`);
    expect(deleted.status).toBe(200);
    expect(db.prepare("SELECT id FROM gps_devices WHERE id = ?").get(created.body.data.id)).toBeUndefined();
  });
});
