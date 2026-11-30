import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "http";
import { v4 as uuid } from "uuid";
import { db, initSchema } from "../db";
import { signAccessToken, type AuthUser } from "../middleware/auth";
import globalRouter from "./global";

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

async function get(path: string, token?: string, clientId?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(clientId ? { "x-fms-client-id": clientId } : {}),
    },
  });
  const body: any = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

describe("Global platform utilities", () => {
  beforeAll(async () => {
    initSchema();

    ownClientId = uuid();
    otherClientId = uuid();
    db.prepare("INSERT INTO clients (id, name) VALUES (?, ?)").run(ownClientId, `Global Client ${suffix}`);
    db.prepare("INSERT INTO clients (id, name) VALUES (?, ?)").run(otherClientId, `Other Global ${suffix}`);

    ownVehicleId = uuid();
    otherVehicleId = uuid();
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, vehicle_type, fuel_type, department, client_id, status)
      VALUES (?, ?, ?, 'Toyota', 'Hilux', 'Utility', 'Diesel', 'Operations', ?, 'active')
    `).run(ownVehicleId, `GV-${suffix}`, `GR-${suffix}`, ownClientId);
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, vehicle_type, fuel_type, department, client_id, status)
      VALUES (?, ?, ?, 'Isuzu', 'D-Max', 'Utility', 'Diesel', 'Operations', ?, 'active')
    `).run(otherVehicleId, `GO-${suffix}`, `GRO-${suffix}`, otherClientId);

    ownImei = `GIMEI-${suffix}`;
    otherImei = `GOIMEI-${suffix}`;
    db.prepare(`
      INSERT INTO gps_devices (id, vehicle_id, device_identifier, device_type, device_model, client_id, status, last_seen_at)
      VALUES (?, ?, ?, 'teltonika', 'FMB125', ?, 'active', datetime('now', '-1 minute'))
    `).run(uuid(), ownVehicleId, ownImei, ownClientId);
    db.prepare(`
      INSERT INTO gps_devices (id, vehicle_id, device_identifier, device_type, device_model, client_id, status, last_seen_at)
      VALUES (?, ?, ?, 'teltonika', 'FMB125', ?, 'active', datetime('now', '-2 hours'))
    `).run(uuid(), otherVehicleId, otherImei, otherClientId);

    db.prepare(`
      INSERT INTO fleet_exceptions (id, severity, category, rule_code, vehicle_id, description, status)
      VALUES (?, 'critical', 'compliance', ?, ?, ?, 'open')
    `).run(uuid(), `GRULE_${suffix}`, ownVehicleId, `Own critical ${suffix}`);
    db.prepare(`
      INSERT INTO fleet_exceptions (id, severity, category, rule_code, vehicle_id, description, status)
      VALUES (?, 'warning', 'security', ?, ?, ?, 'open')
    `).run(uuid(), `GORULE_${suffix}`, otherVehicleId, `Other warning ${suffix}`);

    db.prepare(`
      INSERT INTO fleet_alerts (id, imei, vehicle_id, alert_type, severity, message)
      VALUES (?, ?, ?, ?, 'critical', ?)
    `).run(uuid(), ownImei, ownVehicleId, `OWN_ALERT_${suffix}`, `Own alert ${suffix}`);
    db.prepare(`
      INSERT INTO fleet_alerts (id, imei, vehicle_id, alert_type, severity, message)
      VALUES (?, ?, ?, ?, 'warning', ?)
    `).run(uuid(), otherImei, otherVehicleId, `OTHER_ALERT_${suffix}`, `Other alert ${suffix}`);

    db.prepare(`
      INSERT INTO device_commands (id, imei, vehicle_id, command_type, status)
      VALUES (?, ?, ?, 'diagnostic', 'queued')
    `).run(uuid(), ownImei, ownVehicleId);
    db.prepare(`
      INSERT INTO device_commands (id, imei, vehicle_id, command_type, status)
      VALUES (?, ?, ?, 'diagnostic', 'sent')
    `).run(uuid(), otherImei, otherVehicleId);

    const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get() as { id: string } | undefined;
    const clientRole = db.prepare("SELECT id FROM roles WHERE name = 'client_user'").get() as { id: string } | undefined;
    const adminRoleId = adminRole?.id ?? uuid();
    const clientRoleId = clientRole?.id ?? uuid();
    if (!adminRole) db.prepare("INSERT INTO roles (id, name, description) VALUES (?, 'admin', 'Admin')").run(adminRoleId);
    if (!clientRole) db.prepare("INSERT INTO roles (id, name, description) VALUES (?, 'client_user', 'Client')").run(clientRoleId);

    const adminId = uuid();
    const clientUserId = uuid();
    db.prepare("INSERT INTO users (id, email, password_hash, full_name, role_id, status) VALUES (?, ?, 'hash', ?, ?, 'active')")
      .run(adminId, `global_admin_${suffix}@dspng.tech`, `G Admin ${suffix}`, adminRoleId);
    db.prepare("INSERT INTO users (id, email, password_hash, full_name, role_id, status) VALUES (?, ?, 'hash', 'Global Client', ?, 'active')")
      .run(clientUserId, `global_client_${suffix}@dspng.tech`, clientRoleId);
    db.prepare("INSERT INTO user_clients (user_id, client_id) VALUES (?, ?)").run(clientUserId, ownClientId);

    adminToken = signAccessToken({
      id: adminId,
      email: "global-admin@test",
      roleName: "admin",
      airportId: null,
      clientIds: [],
    } as AuthUser);
    clientToken = signAccessToken({
      id: clientUserId,
      email: "global-client@test",
      roleName: "client_user",
      airportId: null,
      clientIds: [ownClientId],
    } as AuthUser);

    const app = express();
    app.use(express.json());
    app.use("/api/v1/global", globalRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("requires authentication", async () => {
    const { status } = await get("/api/v1/global/summary");
    expect(status).toBe(401);
  });

  it("returns platform-wide summary counts for an admin", async () => {
    const { status, body } = await get("/api/v1/global/summary", adminToken);
    expect(status).toBe(200);
    expect(body.data.vehicles.total).toBeGreaterThanOrEqual(2);
    expect(body.data.vehicles.devices).toBeGreaterThanOrEqual(2);
    expect(body.data.vehicles.offlineDevices).toBeGreaterThanOrEqual(1);
    expect(body.data.exceptions.critical).toBeGreaterThanOrEqual(1);
    expect(body.data.exceptions.warning).toBeGreaterThanOrEqual(1);
    expect(body.data.exceptions.open).toBeGreaterThanOrEqual(2);
    expect(body.data.alerts.unacknowledged).toBeGreaterThanOrEqual(2);
    expect(body.data.commands.pending).toBeGreaterThanOrEqual(2);
    expect(body.data.scope.clientId).toBeNull();
  });

  it("scopes summary and notifications for client users", async () => {
    const summary = await get("/api/v1/global/summary", clientToken);
    expect(summary.status).toBe(200);
    expect(summary.body.data.vehicles.total).toBe(1);
    expect(summary.body.data.exceptions).toMatchObject({ critical: 1, warning: 0, open: 1 });
    expect(summary.body.data.alerts.unacknowledged).toBe(1);
    expect(summary.body.data.commands.pending).toBe(1);

    const notifications = await get("/api/v1/global/notifications", clientToken);
    expect(notifications.status).toBe(200);
    expect(notifications.body.data.items).toHaveLength(2);
    expect(notifications.body.data.items.map((item: any) => item.vehicle_number)).toEqual(
      expect.arrayContaining([`GV-${suffix}`])
    );
    expect(notifications.body.data.items.every((item: any) => item.href === "/telemetry")).toBe(true);
  });

  it("narrows a fleet-wide caller to the selected client", async () => {
    const { status, body } = await get("/api/v1/global/summary", adminToken, ownClientId);
    expect(status).toBe(200);
    expect(body.data.vehicles.total).toBe(1);
    expect(body.data.exceptions).toMatchObject({ critical: 1, warning: 0, open: 1 });
    expect(body.data.alerts.unacknowledged).toBe(1);
    expect(body.data.commands.pending).toBe(1);
    expect(body.data.scope.clientId).toBe(ownClientId);
  });

  it("ignores a client scope outside the caller's allowed clients", async () => {
    const { status, body } = await get("/api/v1/global/summary", clientToken, otherClientId);
    expect(status).toBe(200);
    expect(body.data.vehicles.total).toBe(1);
    expect(body.data.scope.clientId).toBeNull();
  });

  it("returns scope options the caller may select", async () => {
    const admin = await get("/api/v1/global/scope-options", adminToken);
    expect(admin.status).toBe(200);
    expect(admin.body.data.clients.map((client: any) => client.id)).toEqual(
      expect.arrayContaining([ownClientId, otherClientId])
    );
    expect(admin.body.data.canSelectAll).toBe(true);

    const scopedAdmin = await get("/api/v1/global/scope-options", adminToken, ownClientId);
    expect(scopedAdmin.status).toBe(200);
    expect(scopedAdmin.body.data.clients.map((client: any) => client.id)).toEqual(
      expect.arrayContaining([ownClientId, otherClientId])
    );
    expect(scopedAdmin.body.data.selectedClientId).toBe(ownClientId);
    expect(scopedAdmin.body.data.canSelectAll).toBe(true);

    const client = await get("/api/v1/global/scope-options", clientToken);
    expect(client.status).toBe(200);
    expect(client.body.data.clients.map((item: any) => item.id)).toEqual([ownClientId]);
    expect(client.body.data.canSelectAll).toBe(false);
  });
});
