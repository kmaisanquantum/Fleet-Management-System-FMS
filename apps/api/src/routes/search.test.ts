import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "http";
import { v4 as uuid } from "uuid";
import { db, initSchema } from "../db";
import { signAccessToken, type AuthUser } from "../middleware/auth";
import searchRouter from "./search";

let server: Server;
let baseUrl: string;
let adminToken: string;
let clientToken: string;

const suffix = uuid().substring(0, 8);
let ownClientId: string;
let otherClientId: string;
let ownVehicleId: string;
let otherVehicleId: string;
let ownImei: string;
let otherImei: string;
let ownDriverId: string;

async function get(path: string, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const body: any = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

function groupTypes(body: any): string[] {
  return (body?.data?.groups ?? []).map((group: any) => group.type);
}

describe("Platform search", () => {
  beforeAll(async () => {
    initSchema();

    ownClientId = uuid();
    otherClientId = uuid();
    db.prepare("INSERT INTO clients (id, name) VALUES (?, ?)").run(ownClientId, `Search Client ${suffix}`);
    db.prepare("INSERT INTO clients (id, name) VALUES (?, ?)").run(otherClientId, `Other Client ${suffix}`);

    ownVehicleId = uuid();
    otherVehicleId = uuid();
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, vehicle_type, fuel_type, department, client_id, status)
      VALUES (?, ?, ?, 'Toyota', 'Hilux', 'Utility', 'Diesel', 'Operations', ?, 'active')
    `).run(ownVehicleId, `SV-${suffix}`, `SR-${suffix}`, ownClientId);
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, vehicle_type, fuel_type, department, client_id, status)
      VALUES (?, ?, ?, 'Isuzu', 'D-Max', 'Utility', 'Diesel', 'Operations', ?, 'active')
    `).run(otherVehicleId, `OV-${suffix}`, `OR-${suffix}`, otherClientId);

    ownImei = `SIMEI-${suffix}`;
    otherImei = `OIMEI-${suffix}`;
    db.prepare(`
      INSERT INTO gps_devices (id, vehicle_id, device_identifier, device_type, device_model, client_id, status)
      VALUES (?, ?, ?, 'teltonika', 'FMB125', ?, 'active')
    `).run(uuid(), ownVehicleId, ownImei, ownClientId);
    db.prepare(`
      INSERT INTO gps_devices (id, vehicle_id, device_identifier, device_type, device_model, client_id, status)
      VALUES (?, ?, ?, 'teltonika', 'FMB125', ?, 'active')
    `).run(uuid(), otherVehicleId, otherImei, otherClientId);

    ownDriverId = uuid();
    db.prepare(`
      INSERT INTO drivers (id, employee_number, name, department, licence_number, licence_expiry, authorisation_status)
      VALUES (?, ?, ?, 'Operations', ?, '2030-01-01', 'authorised')
    `).run(ownDriverId, `SE-${suffix}`, `S Driver ${suffix}`, `SL-${suffix}`);

    db.prepare(`
      INSERT INTO fuel_cards (id, card_number, provider, vehicle_id, status)
      VALUES (?, ?, ?, ?, 'active')
    `).run(uuid(), `SC-${suffix}`, `SProvider ${suffix}`, ownVehicleId);

    db.prepare(`
      INSERT INTO fleet_exceptions (id, severity, category, rule_code, vehicle_id, description, status)
      VALUES (?, 'warning', 'security', ?, ?, ?, 'open')
    `).run(uuid(), `SRULE_${suffix}`, ownVehicleId, `S exception ${suffix}`);

    db.prepare(`
      INSERT INTO camera_feeds (id, name, scope, depot, vehicle_id, imei, client_id)
      VALUES (?, ?, 'vehicle', 'Depot', ?, ?, ?)
    `).run(uuid(), `SCam ${suffix}`, ownVehicleId, ownImei, ownClientId);

    const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get() as { id: string } | undefined;
    const clientRole = db.prepare("SELECT id FROM roles WHERE name = 'client_user'").get() as { id: string } | undefined;
    const adminRoleId = adminRole?.id ?? uuid();
    const clientRoleId = clientRole?.id ?? uuid();
    if (!adminRole) db.prepare("INSERT INTO roles (id, name, description) VALUES (?, 'admin', 'Admin')").run(adminRoleId);
    if (!clientRole) db.prepare("INSERT INTO roles (id, name, description) VALUES (?, 'client_user', 'Client')").run(clientRoleId);

    const adminId = uuid();
    const clientUserId = uuid();
    db.prepare("INSERT INTO users (id, email, password_hash, full_name, role_id, status) VALUES (?, ?, 'hash', ?, ?, 'active')")
      .run(adminId, `search_admin_${suffix}@dspng.tech`, `S Admin ${suffix}`, adminRoleId);
    db.prepare("INSERT INTO users (id, email, password_hash, full_name, role_id, status) VALUES (?, ?, 'hash', 'Client User', ?, 'active')")
      .run(clientUserId, `search_client_${suffix}@dspng.tech`, clientRoleId);
    db.prepare("INSERT INTO user_clients (user_id, client_id) VALUES (?, ?)").run(clientUserId, ownClientId);

    adminToken = signAccessToken({
      id: adminId,
      email: "search-admin@test",
      roleName: "admin",
      airportId: null,
      clientIds: [],
    } as AuthUser);
    clientToken = signAccessToken({
      id: clientUserId,
      email: "search-client@test",
      roleName: "client_user",
      airportId: null,
      clientIds: [ownClientId],
    } as AuthUser);

    const app = express();
    app.use(express.json());
    app.use("/api/v1/search", searchRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("requires authentication", async () => {
    const { status } = await get("/api/v1/search?q=test");
    expect(status).toBe(401);
  });

  it("returns grouped results across the platform for an admin", async () => {
    const { status, body } = await get(`/api/v1/search?q=${encodeURIComponent(suffix)}`, adminToken);
    expect(status).toBe(200);
    expect(groupTypes(body)).toEqual(
      expect.arrayContaining(["vehicles", "devices", "drivers", "fuel_cards", "exceptions", "cameras", "users"])
    );

    const vehicles = body.data.groups.find((group: any) => group.type === "vehicles");
    expect(vehicles.results.map((result: any) => result.title)).toEqual(
      expect.arrayContaining([`SV-${suffix}`, `OV-${suffix}`])
    );
    expect(vehicles.results[0].href).toMatch(/^\/vehicles\//);
    expect(vehicles.results.every((result: any) => result.device_imei)).toBe(true);

    const devices = body.data.groups.find((group: any) => group.type === "devices");
    expect(devices.results.map((result: any) => result.href)).toEqual(
      expect.arrayContaining([`/telemetry/device/${ownImei}`, `/telemetry/device/${otherImei}`])
    );
    expect(devices.results.every((result: any) => result.device_imei)).toBe(true);

    const exceptions = body.data.groups.find((group: any) => group.type === "exceptions");
    expect(exceptions.results[0].href).toBe(`/exceptions?search=${encodeURIComponent(`SRULE_${suffix}`)}`);
  });

  it("scopes results and hides staff-only groups for client users", async () => {
    const { status, body } = await get(`/api/v1/search?q=${encodeURIComponent(suffix)}`, clientToken);
    expect(status).toBe(200);
    expect(groupTypes(body)).toEqual(["vehicles", "devices"]);

    const vehicles = body.data.groups.find((group: any) => group.type === "vehicles");
    expect(vehicles.results.map((result: any) => result.title)).toEqual([`SV-${suffix}`]);

    const devices = body.data.groups.find((group: any) => group.type === "devices");
    expect(devices.results.map((result: any) => result.href)).toEqual([`/telemetry/device/${ownImei}`]);
  });

  it("returns no groups for a query shorter than two characters", async () => {
    const { status, body } = await get("/api/v1/search?q=a", adminToken);
    expect(status).toBe(200);
    expect(body.data.groups).toEqual([]);
  });

  it("treats LIKE wildcards as literal characters", async () => {
    const { status, body } = await get("/api/v1/search?q=%25", adminToken);
    expect(status).toBe(200);
    expect(body.data.groups).toEqual([]);
  });
});
