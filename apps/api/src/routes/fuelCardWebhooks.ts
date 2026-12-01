import crypto from "crypto";
import express, { Router } from "express";
import { v4 as uuid } from "uuid";
import { db } from "../db";
import { createFuelCardTransaction } from "../services/fuelCards";
import { writeAudit } from "../utils/audit";

/**
 * Provider-agnostic fuel-card transaction webhook.
 *
 * Station/card providers call POST /api/v1/fuel-card-webhooks/:provider with a
 * JSON transaction (or a batch). The payload is normalised, reconciled through
 * the existing fuel-card service, and recorded against a per-provider external
 * transaction id so retries are idempotent.
 *
 * This router is mounted before express.json() so the raw request body is
 * available for HMAC verification.
 */
const router = Router();

const BODY_LIMIT = "1mb";
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]{0,49}$/i;

interface WebhookResult {
  index: number;
  external_id: string;
  status: "processed" | "duplicate" | "failed";
  transaction_id?: string | null;
  error?: string;
}

function secureEquals(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function providerSecret(provider: string): string | null {
  const envKey = `FUEL_CARD_WEBHOOK_SECRET_${provider.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
  return process.env[envKey] || process.env.FUEL_CARD_WEBHOOK_SECRET || null;
}

function isAuthorized(req: express.Request, rawBody: string, secret: string): boolean {
  const bearer = req.header("authorization");
  if (bearer?.toLowerCase().startsWith("bearer ")) {
    return secureEquals(bearer.slice(7).trim(), secret);
  }

  const token = req.header("x-fms-token");
  if (token) return secureEquals(token.trim(), secret);

  const signature =
    req.header("x-fms-signature") ??
    req.header("x-webhook-signature") ??
    req.header("x-hub-signature-256") ??
    req.header("x-signature");
  if (!signature) return false;

  const provided = signature.replace(/^sha256=/i, "").trim().toLowerCase();
  const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return secureEquals(provided, expected);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(row: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function pickNumber(row: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.replace(/,/g, "").trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function extractItems(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.map(asObject).filter((item): item is Record<string, unknown> => !!item);
  const object = asObject(payload);
  if (!object) return [];
  for (const key of ["transactions", "events", "items", "records", "data"]) {
    const candidate = object[key];
    if (Array.isArray(candidate)) {
      return candidate.map(asObject).filter((item): item is Record<string, unknown> => !!item);
    }
    const nested = asObject(candidate);
    if (nested) {
      for (const nestedKey of ["transactions", "events", "items", "records"]) {
        if (Array.isArray(nested[nestedKey])) {
          return nested[nestedKey]
            .map(asObject)
            .filter((item): item is Record<string, unknown> => !!item);
        }
      }
    }
  }
  return [object];
}

function normalizeTimestamp(row: Record<string, unknown>): string | undefined {
  const raw = pickString(row, ["transaction_at", "datetime", "date_time", "timestamp", "date"]);
  if (!raw) return undefined;
  if (/^\d{10,13}$/.test(raw)) {
    const ms = raw.length === 10 ? Number(raw) * 1000 : Number(raw);
    return new Date(ms).toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const time = pickString(row, ["transaction_time", "time"]);
    return time ? `${raw} ${time}` : raw;
  }
  return raw;
}

function resolveVehicleId(row: Record<string, unknown>): string | undefined {
  const ref = pickString(row, [
    "vehicle_id",
    "vehicle_number",
    "registration_number",
    "vehicle",
    "registration",
    "vehicle_ref",
  ]);
  if (!ref) return undefined;
  const vehicle = db
    .prepare("SELECT id FROM vehicles WHERE id = ? OR vehicle_number = ? OR registration_number = ? LIMIT 1")
    .get(ref, ref, ref) as { id: string } | undefined;
  return vehicle?.id;
}

function resolveStation(row: Record<string, unknown>): {
  name?: string;
  lat?: number;
  lon?: number;
} {
  const code = pickString(row, ["station_code", "site_code", "station_id", "site_id", "station_ref"]);
  const name = pickString(row, ["station_name", "site_name", "station", "site"]);
  let station: { name: string; lat: number; lon: number } | undefined;
  if (code) {
    station = db
      .prepare("SELECT name, lat, lon FROM fuel_stations WHERE code = ? OR id = ? OR external_id = ? LIMIT 1")
      .get(code, code, code) as { name: string; lat: number; lon: number } | undefined;
  }
  if (!station && name) {
    station = db.prepare("SELECT name, lat, lon FROM fuel_stations WHERE name = ? LIMIT 1").get(name) as
      | { name: string; lat: number; lon: number }
      | undefined;
  }
  return {
    name: name ?? station?.name,
    lat: pickNumber(row, ["station_lat", "station_latitude", "site_lat", "site_latitude"]) ?? station?.lat,
    lon: pickNumber(row, ["station_lon", "station_longitude", "site_lon", "site_longitude", "station_lng", "site_lng"]) ?? station?.lon,
  };
}

function normalizeItem(
  row: Record<string, unknown>
): {
  cardNumber: string;
  vehicleId?: string;
  imei?: string;
  transactionAt?: string;
  stationName?: string;
  stationLat?: number;
  stationLon?: number;
  liters: number;
  amount?: number;
  currency?: string;
  gpsLat?: number;
  gpsLon?: number;
  externalId: string;
} {
  const cardRef = pickString(row, ["card_id", "fuel_card_id"]);
  const card = cardRef
    ? (db
        .prepare("SELECT card_number FROM fuel_cards WHERE id = ? OR card_number = ? LIMIT 1")
        .get(cardRef, cardRef) as { card_number: string } | undefined)
    : undefined;
  const cardNumber = pickString(row, ["card_number", "card_no", "card", "pan", "card_ref"]) ?? card?.card_number;
  if (!cardNumber) throw new Error("missing card_number");

  const liters = pickNumber(row, ["liters", "litres", "quantity", "volume", "qty"]);
  if (liters == null || liters <= 0) throw new Error("liters must be greater than zero");

  const station = resolveStation(row);
  const providedExternalId = pickString(row, [
    "transaction_id",
    "external_id",
    "provider_transaction_id",
    "reference",
    "receipt_ref",
    "invoice_number",
    "id",
  ]);
  const transactionAt = normalizeTimestamp(row);
  const vehicleId = resolveVehicleId(row);
  const imei = pickString(row, ["imei", "device_imei", "tracker_imei"]);
  const amount = pickNumber(row, ["amount", "total_amount", "total", "cost", "value"]);
  const fingerprint = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        cardNumber,
        transactionAt: transactionAt ?? null,
        liters,
        amount: amount ?? null,
        station: station.name ?? null,
        vehicleId: vehicleId ?? null,
        imei: imei ?? null,
      })
    )
    .digest("hex")
    .slice(0, 32);

  return {
    cardNumber,
    vehicleId,
    imei,
    transactionAt,
    stationName: station.name,
    stationLat: station.lat,
    stationLon: station.lon,
    liters,
    amount,
    currency: pickString(row, ["currency", "currency_code", "ccy"]),
    gpsLat: pickNumber(row, ["gps_lat", "vehicle_lat", "telemetry_lat", "latitude"]),
    gpsLon: pickNumber(row, ["gps_lon", "vehicle_lon", "telemetry_lon", "longitude", "gps_lng", "vehicle_lng"]),
    externalId: providedExternalId ?? `auto:${fingerprint}`,
  };
}

interface EventRow {
  id: string;
  status: string;
  transaction_id: string | null;
}

function beginEvent(
  provider: string,
  externalId: string,
  requestId: string,
  rawPayload: string
): { eventId: string; existing?: EventRow } {
  const eventId = uuid();
  try {
    db.prepare(
      `INSERT INTO fuel_card_webhook_events (id, provider, external_id, status, request_id, raw_payload)
       VALUES (?, ?, ?, 'received', ?, ?)`
    ).run(eventId, provider, externalId, requestId, rawPayload);
    return { eventId };
  } catch (error) {
    if (!(error instanceof Error) || !/UNIQUE/i.test(error.message)) throw error;
    const existing = db
      .prepare("SELECT id, status, transaction_id FROM fuel_card_webhook_events WHERE provider = ? AND external_id = ?")
      .get(provider, externalId) as EventRow | undefined;
    if (!existing) throw error;
    if (!existing.transaction_id && (existing.status === "failed" || existing.status === "received")) {
      db.prepare(
        `UPDATE fuel_card_webhook_events
         SET status = 'received', request_id = ?, raw_payload = ?, error = NULL, processed_at = NULL
         WHERE id = ?`
      ).run(requestId, rawPayload, existing.id);
      return { eventId: existing.id };
    }
    return { eventId: existing.id, existing };
  }
}

function finishEvent(eventId: string, status: "processed" | "duplicate" | "failed", transactionId?: string, error?: string) {
  db.prepare(
    `UPDATE fuel_card_webhook_events
     SET status = ?, transaction_id = ?, error = ?, processed_at = datetime('now')
     WHERE id = ?`
  ).run(status, transactionId ?? null, error ?? null, eventId);
}

router.use(express.text({ type: "*/*", limit: BODY_LIMIT }));

router.post("/:provider", (req, res, next) => {
  try {
    const provider = String(req.params.provider ?? "").trim().toLowerCase();
    if (!PROVIDER_PATTERN.test(provider)) {
      return res.status(400).json({ error: "Invalid provider name" });
    }

    const secret = providerSecret(provider);
    if (!secret) {
      return res.status(503).json({
        error: "Fuel card webhook is not configured",
        details: `Set FUEL_CARD_WEBHOOK_SECRET or FUEL_CARD_WEBHOOK_SECRET_${provider
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "_")}`,
      });
    }

    const rawBody = typeof req.body === "string" ? req.body : "";
    if (!rawBody.trim()) return res.status(400).json({ error: "Request body is required" });
    if (!isAuthorized(req, rawBody, secret)) {
      return res.status(401).json({ error: "Invalid webhook signature or token" });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: "Request body must be valid JSON" });
    }

    const items = extractItems(payload);
    if (items.length === 0) return res.status(400).json({ error: "No transactions found in payload" });
    if (items.length > 1000) return res.status(413).json({ error: "A batch may contain at most 1,000 transactions" });

    const requestId =
      (req.header("x-request-id") ?? req.header("x-fms-request-id") ?? uuid())
        .replace(/[^A-Za-z0-9._:-]/g, "")
        .slice(0, 120) || uuid();
    const results: WebhookResult[] = [];
    let processed = 0;
    let duplicates = 0;
    let failed = 0;

    items.forEach((item, index) => {
      let externalId = "";
      try {
        const normalized = normalizeItem(item);
        externalId = normalized.externalId;
        const rawItem = JSON.stringify(item);
        const { eventId, existing } = beginEvent(provider, externalId, requestId, rawItem);

        if (existing) {
          duplicates += 1;
          results.push({
            index,
            external_id: externalId,
            status: "duplicate",
            transaction_id: existing.transaction_id,
          });
          return;
        }

        const created = createFuelCardTransaction({
          ...normalized,
          provider,
          externalId,
        });
        const transactionId = String(created.transaction.id);
        const status = created.duplicate ? "duplicate" : "processed";
        finishEvent(eventId, status, transactionId);
        if (created.duplicate) duplicates += 1;
        else processed += 1;
        results.push({ index, external_id: externalId, status, transaction_id: transactionId });

        try {
          writeAudit({
            role: "fuel_card_webhook",
            action: created.duplicate ? "FUEL_CARD_WEBHOOK_DUPLICATE" : "FUEL_CARD_WEBHOOK_INGESTED",
            entity: "fuel_card_transactions",
            entityId: transactionId,
            newValue: {
              provider,
              external_id: externalId,
              request_id: requestId,
              status: created.transaction.status,
              alerts_created: created.alertsCreated,
            },
          });
        } catch {
          // Audit failure must not turn a stored transaction into a retryable failure.
        }
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        if (externalId) {
          const event = db
            .prepare("SELECT id FROM fuel_card_webhook_events WHERE provider = ? AND external_id = ?")
            .get(provider, externalId) as { id: string } | undefined;
          if (event) finishEvent(event.id, "failed", undefined, message);
        }
        results.push({ index, external_id: externalId || `item:${index}`, status: "failed", error: message });
      }
    });

    res.setHeader("X-FMS-Request-Id", requestId);
    return res.status(200).json({
      data: {
        provider,
        request_id: requestId,
        received: items.length,
        processed,
        duplicates,
        failed,
        results,
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
