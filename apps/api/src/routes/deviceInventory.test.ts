import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "http";
import { v4 as uuid } from "uuid";
import { db, initSchema } from "../db";
import { AuthUser, signAccessToken } from "../middleware/auth";
import deviceInventoryRouter from "./deviceInventory";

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

  it("deletes a device without telemetry history", async () => {
    const identifier = `DEL-${suffix}`;
    const created = await request("POST", "", { deviceIdentifier: identifier, adapterKey: "generic-http" });
    expect(created.status).toBe(201);

    const deleted = await request("DELETE", `/${created.body.data.id}`);
    expect(deleted.status).toBe(200);
    expect(db.prepare("SELECT id FROM gps_devices WHERE id = ?").get(created.body.data.id)).toBeUndefined();
  });
});
