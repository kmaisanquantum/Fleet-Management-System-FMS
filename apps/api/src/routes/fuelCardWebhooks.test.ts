import crypto from "crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "http";
import { v4 as uuid } from "uuid";
import { db, initSchema } from "../db";
import fuelCardWebhooksRouter from "./fuelCardWebhooks";

const SECRET = "test-fuel-card-webhook-secret";
const PROVIDER_SECRET = "test-puma-webhook-secret";

let server: Server;
let baseUrl: string;
let clientId: string;
let vehicleId: string;
let cardNumber: string;
let stationCode: string;

const TXN_TIME = "2026-05-01T01:00:00Z";

function signature(body: string, secret = PROVIDER_SECRET): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
}

async function postRaw(provider: string, body: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}/api/v1/fuel-card-webhooks/${provider}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
  const data: any = await res.json().catch(() => ({}));
  return { status: res.status, body: data, headers: res.headers };
}

describe("Fuel card provider webhook", () => {
  beforeAll(async () => {
    initSchema();
    process.env.FUEL_CARD_WEBHOOK_SECRET = SECRET;
    process.env.FUEL_CARD_WEBHOOK_SECRET_PUMA = PROVIDER_SECRET;

    const suffix = uuid().substring(0, 8);
    clientId = uuid();
    db.prepare("INSERT INTO clients (id, name) VALUES (?, ?)").run(clientId, `Webhook Client ${suffix}`);

    vehicleId = uuid();
    db.prepare(`
      INSERT INTO vehicles (id, vehicle_number, registration_number, make, model, vehicle_type, fuel_type, department, client_id, status, tank_capacity_litres)
      VALUES (?, ?, ?, 'Toyota', 'Hilux', 'Utility', 'Diesel', 'Operations', ?, 'active', 80)
    `).run(vehicleId, `WH-V-${suffix}`, `WH-R-${suffix}`, clientId);

    const imei = `35401666${suffix}`;
    db.prepare(`
      INSERT INTO gps_devices (id, vehicle_id, device_identifier, device_type, device_model, client_id, status, last_seen_at)
      VALUES (?, ?, ?, 'teltonika', 'FMB125', ?, 'active', datetime('now'))
    `).run(uuid(), vehicleId, imei, clientId);

    db.prepare(`
      INSERT INTO telemetry_records (id, vehicle_id, imei, lat, lon, speed_kmh, ignition, odometer_km, fuel_liters, recorded_at)
      VALUES (?, ?, ?, -9.4438, 147.1803, 0, 1, 1300, 40, '2026-05-01 01:00:00')
    `).run(uuid(), vehicleId, imei);

    stationCode = `STN-WH-${suffix}`;
    db.prepare(`
      INSERT INTO fuel_stations (id, name, code, station_type, lat, lon, address, status)
      VALUES (?, ?, ?, 'station', -9.4438, 147.1803, 'Webhook test station', 'active')
    `).run(uuid(), `Webhook Station ${suffix}`, stationCode);

    cardNumber = `WH-CARD-${suffix}`;
    db.prepare(`
      INSERT INTO fuel_cards (
        id, card_number, provider, vehicle_id, assigned_vehicle_id, assigned_imei,
        status, daily_limit_liters, monthly_limit_amount
      ) VALUES (?, ?, 'Puma', ?, ?, ?, 'active', 100, 1000)
    `).run(uuid(), cardNumber, vehicleId, vehicleId, imei);

    const app = express();
    app.use("/api/v1/fuel-card-webhooks", fuelCardWebhooksRouter);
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

  it("rejects requests without a signature", async () => {
    const body = JSON.stringify({ card_number: cardNumber, liters: 10 });
    const { status } = await postRaw("puma", body);
    expect(status).toBe(401);
  });

  it("rejects an invalid signature", async () => {
    const body = JSON.stringify({ card_number: cardNumber, liters: 10 });
    const { status } = await postRaw("puma", body, { "X-FMS-Signature": "sha256=deadbeef" });
    expect(status).toBe(401);
  });

  it("ingests a signed transaction and reconciles it", async () => {
    const payload = {
      transaction_id: `EXT-${uuid()}`,
      card_number: cardNumber,
      station_code: stationCode,
      transaction_at: TXN_TIME,
      liters: 40,
      amount: 150,
      currency: "PGK",
      vehicle_number: `WH-V-`,
    };
    // Use the actual seeded vehicle number, not a prefix.
    const vehicle = db.prepare("SELECT vehicle_number FROM vehicles WHERE id = ?").get(vehicleId) as { vehicle_number: string };
    payload.vehicle_number = vehicle.vehicle_number;

    const body = JSON.stringify(payload);
    const { status, body: response, headers } = await postRaw("puma", body, {
      "X-FMS-Signature": signature(body),
      "X-Request-Id": "req-webhook-1",
    });

    expect(status).toBe(200);
    expect(headers.get("x-fms-request-id")).toBe("req-webhook-1");
    expect(response.data).toMatchObject({ provider: "puma", received: 1, processed: 1, duplicates: 0, failed: 0 });
    expect(response.data.results[0].status).toBe("processed");

    const txn = db
      .prepare("SELECT * FROM fuel_card_transactions WHERE provider = 'puma' AND external_id = ?")
      .get(payload.transaction_id) as any;
    expect(txn).toBeTruthy();
    expect(txn.status).toBe("matched");
    expect(txn.station_name).toContain("Webhook Station");
    expect(txn.distance_km).toBeLessThan(1);

    const event = db
      .prepare("SELECT status, request_id, transaction_id FROM fuel_card_webhook_events WHERE provider = 'puma' AND external_id = ?")
      .get(payload.transaction_id) as any;
    expect(event.status).toBe("processed");
    expect(event.request_id).toBe("req-webhook-1");
    expect(event.transaction_id).toBe(txn.id);
  });

  it("treats a retry with the same external id as idempotent", async () => {
    const externalId = `EXT-${uuid()}`;
    const payload = {
      transaction_id: externalId,
      card_number: cardNumber,
      station_code: stationCode,
      transaction_at: TXN_TIME,
      liters: 12,
      amount: 50,
    };
    const body = JSON.stringify(payload);
    const first = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(first.status).toBe(200);
    expect(first.body.data.processed).toBe(1);

    const before = db
      .prepare("SELECT COUNT(*) AS count FROM fuel_card_transactions WHERE provider = 'puma' AND external_id = ?")
      .get(externalId) as { count: number };
    const second = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(second.status).toBe(200);
    expect(second.body.data).toMatchObject({ processed: 0, duplicates: 1, failed: 0 });
    expect(second.body.data.results[0].status).toBe("duplicate");
    const after = db
      .prepare("SELECT COUNT(*) AS count FROM fuel_card_transactions WHERE provider = 'puma' AND external_id = ?")
      .get(externalId) as { count: number };
    expect(after.count).toBe(before.count);
  });

  it("accepts a bearer token and a provider-specific secret", async () => {
    const payload = {
      transaction_id: `EXT-${uuid()}`,
      card_number: cardNumber,
      station_code: stationCode,
      transaction_at: TXN_TIME,
      liters: 8,
      amount: 30,
    };
    const body = JSON.stringify(payload);
    const bearer = await postRaw("puma", body, { Authorization: `Bearer ${PROVIDER_SECRET}` });
    expect(bearer.status).toBe(200);
    expect(bearer.body.data.processed).toBe(1);

    const wrongGlobal = await postRaw("puma", JSON.stringify({ ...payload, transaction_id: `EXT-${uuid()}` }), {
      Authorization: `Bearer ${SECRET}`,
    });
    expect(wrongGlobal.status).toBe(401);
  });

  it("accepts batch payloads and common provider field aliases", async () => {
    const payload = {
      transactions: [
        {
          id: `ALIAS-${uuid()}`,
          card_no: cardNumber,
          site_code: stationCode,
          datetime: TXN_TIME,
          quantity: 5,
          total: 20,
        },
        {
          reference: `ALIAS-${uuid()}`,
          card: cardNumber,
          site: stationCode,
          date: "2026-05-01",
          time: "01:00:00",
          litres: 6,
          cost: 24,
        },
      ],
    };
    const body = JSON.stringify(payload);
    const { status, body: response } = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(status).toBe(200);
    expect(response.data).toMatchObject({ received: 2, processed: 2, duplicates: 0, failed: 0 });
  });

  it("flags an unknown card but still records the provider transaction", async () => {
    const externalId = `UNKNOWN-${uuid()}`;
    const payload = {
      transaction_id: externalId,
      card_number: `NOT-REGISTERED-${uuid()}`,
      station_code: stationCode,
      transaction_at: TXN_TIME,
      liters: 9,
      amount: 35,
    };
    const body = JSON.stringify(payload);
    const { status, body: response } = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(status).toBe(200);
    expect(response.data.processed).toBe(1);
    const txn = db
      .prepare("SELECT status, flag_reason FROM fuel_card_transactions WHERE provider = 'puma' AND external_id = ?")
      .get(externalId) as any;
    expect(txn.status).toBe("flagged");
    expect(txn.flag_reason).toContain("not registered");
  });

  it("rejects malformed JSON after signature verification", async () => {
    const body = "{not-json";
    const { status } = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(status).toBe(400);
  });

  it("generates a stable external id when the provider omits one", async () => {
    const payload = {
      card_number: cardNumber,
      station_code: stationCode,
      transaction_at: TXN_TIME,
      liters: 7,
      amount: 28,
    };
    const body = JSON.stringify(payload);
    const first = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(first.status).toBe(200);
    expect(first.body.data.processed).toBe(1);
    const second = await postRaw("puma", body, { "X-FMS-Signature": signature(body) });
    expect(second.status).toBe(200);
    expect(second.body.data.duplicates).toBe(1);
  });

  it("returns 503 when no webhook secret is configured", async () => {
    delete process.env.FUEL_CARD_WEBHOOK_SECRET;
    delete process.env.FUEL_CARD_WEBHOOK_SECRET_PUMA;
    const body = JSON.stringify({ card_number: cardNumber, liters: 1 });
    const { status } = await postRaw("unconfigured", body, { "X-FMS-Signature": signature(body) });
    expect(status).toBe(503);
    process.env.FUEL_CARD_WEBHOOK_SECRET = SECRET;
    process.env.FUEL_CARD_WEBHOOK_SECRET_PUMA = PROVIDER_SECRET;
  });
});
