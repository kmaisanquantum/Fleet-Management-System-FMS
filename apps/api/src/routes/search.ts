import { Router } from "express";
import { db } from "../db";
import { requireAuth } from "../middleware/auth";
import { resolveClientScopes } from "../utils/scope";

const router = Router();
router.use(requireAuth);

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 80;
const GROUP_LIMIT = 5;

interface SearchResult {
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  /** Active tracker IMEI for vehicle/device results, used by global quick actions. */
  device_imei?: string | null;
}

interface SearchGroup {
  type: string;
  label: string;
  results: SearchResult[];
}

/** Escapes LIKE wildcards so user input is matched literally. */
function likeTerm(query: string): string {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`;
}

function scopeClause(expression: string, scopes: string[] | null): { sql: string; params: string[] } {
  if (!scopes || scopes.length === 0) return { sql: "", params: [] };
  return { sql: ` AND ${expression} IN (${scopes.map(() => "?").join(", ")})`, params: scopes };
}

function subtitle(parts: Array<string | number | null | undefined>): string | null {
  const text = parts.filter((part) => part !== null && part !== undefined && String(part).trim() !== "").join(" · ");
  return text || null;
}

/**
 * GET /api/v1/search?q=
 *
 * Platform-wide search across the entities an operator can navigate to.
 * Results are grouped by entity type and are tenant-scoped for client users;
 * staff-only and admin-only groups are omitted for lower-privileged roles.
 */
router.get("/", (req, res, next) => {
  try {
    const raw = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (raw.length < MIN_QUERY_LENGTH) {
      return res.json({ data: { query: raw, groups: [] as SearchGroup[] } });
    }

    const query = raw.slice(0, MAX_QUERY_LENGTH);
    const term = likeTerm(query);
    const scopes = resolveClientScopes(req.user);
    const isStaff = req.user!.roleName !== "client_user";
    const isAdmin = req.user!.roleName === "admin";
    const groups: SearchGroup[] = [];
    const vehicleScope = scopeClause("v.client_id", scopes);
    const deviceScope = scopeClause("COALESCE(g.client_id, v.client_id)", scopes);
    const cameraScope = scopeClause("COALESCE(cf.client_id, v.client_id)", scopes);

    const vehicles = db
      .prepare(
        `SELECT v.id, v.vehicle_number, v.registration_number, v.make, v.model, v.department, v.status,
                (SELECT g.device_identifier FROM gps_devices g
                 WHERE g.vehicle_id = v.id AND g.status = 'active'
                 ORDER BY g.last_seen_at DESC LIMIT 1) AS device_imei
         FROM vehicles v
         WHERE (
           v.vehicle_number LIKE ? ESCAPE '\\' OR
           v.registration_number LIKE ? ESCAPE '\\' OR
           v.make LIKE ? ESCAPE '\\' OR
           v.model LIKE ? ESCAPE '\\' OR
           v.chassis_vin LIKE ? ESCAPE '\\' OR
           v.engine_number LIKE ? ESCAPE '\\' OR
           v.department LIKE ? ESCAPE '\\' OR
           v.location LIKE ? ESCAPE '\\'
         )${vehicleScope.sql}
         ORDER BY v.vehicle_number ASC
         LIMIT ?`
      )
      .all(term, term, term, term, term, term, term, term, ...vehicleScope.params, GROUP_LIMIT) as any[];
    if (vehicles.length > 0) {
      groups.push({
        type: "vehicles",
        label: "Vehicles",
        results: vehicles.map((row) => ({
          id: row.id,
          title: row.vehicle_number,
          subtitle: subtitle([row.registration_number, [row.make, row.model].filter(Boolean).join(" "), row.department, row.status]),
          href: `/vehicles/${row.id}`,
          device_imei: row.device_imei ?? null,
        })),
      });
    }

    const devices = db
      .prepare(
        `SELECT g.id, g.device_identifier, g.device_model, g.device_type, g.status,
                v.vehicle_number, v.registration_number
         FROM gps_devices g
         LEFT JOIN vehicles v ON v.id = g.vehicle_id
         WHERE (
           g.device_identifier LIKE ? ESCAPE '\\' OR
           g.device_model LIKE ? ESCAPE '\\' OR
           g.device_type LIKE ? ESCAPE '\\' OR
           v.vehicle_number LIKE ? ESCAPE '\\' OR
           v.registration_number LIKE ? ESCAPE '\\'
         )${deviceScope.sql}
         ORDER BY g.device_identifier ASC
         LIMIT ?`
      )
      .all(term, term, term, term, term, ...deviceScope.params, GROUP_LIMIT) as any[];
    if (devices.length > 0) {
      groups.push({
        type: "devices",
        label: "Devices & IMEIs",
        results: devices.map((row) => ({
          id: row.id,
          title: row.device_identifier,
          subtitle: subtitle([row.device_model, row.vehicle_number, row.status]),
          href: `/telemetry/device/${encodeURIComponent(row.device_identifier)}`,
          device_imei: row.device_identifier,
        })),
      });
    }

    if (isStaff) {
      const drivers = db
        .prepare(
          `SELECT d.id, d.name, d.employee_number, d.department, d.licence_number, d.authorisation_status
           FROM drivers d
           WHERE (
             d.name LIKE ? ESCAPE '\\' OR
             d.employee_number LIKE ? ESCAPE '\\' OR
             d.licence_number LIKE ? ESCAPE '\\' OR
             d.department LIKE ? ESCAPE '\\'
           )
           ORDER BY d.name ASC
           LIMIT ?`
        )
        .all(term, term, term, term, GROUP_LIMIT) as any[];
      if (drivers.length > 0) {
        groups.push({
          type: "drivers",
          label: "Drivers",
          results: drivers.map((row) => ({
            id: row.id,
            title: row.name,
            subtitle: subtitle([row.employee_number, row.department, row.authorisation_status]),
            href: `/drivers/${row.id}`,
          })),
        });
      }

      const cards = db
        .prepare(
          `SELECT fc.id, fc.card_number, fc.provider, fc.status, v.vehicle_number
           FROM fuel_cards fc
           LEFT JOIN vehicles v ON v.id = COALESCE(fc.assigned_vehicle_id, fc.vehicle_id)
           WHERE (
             fc.card_number LIKE ? ESCAPE '\\' OR
             fc.provider LIKE ? ESCAPE '\\' OR
             fc.notes LIKE ? ESCAPE '\\' OR
             v.vehicle_number LIKE ? ESCAPE '\\'
           )${vehicleScope.sql}
           ORDER BY fc.card_number ASC
           LIMIT ?`
        )
        .all(term, term, term, term, ...vehicleScope.params, GROUP_LIMIT) as any[];
      if (cards.length > 0) {
        groups.push({
          type: "fuel_cards",
          label: "Fuel Cards",
          results: cards.map((row) => ({
            id: row.id,
            title: row.card_number,
            subtitle: subtitle([row.provider, row.vehicle_number, row.status]),
            href: `/fuel-cards?search=${encodeURIComponent(row.card_number)}`,
          })),
        });
      }

      const exceptions = db
        .prepare(
          `SELECT fe.id, fe.rule_code, fe.description, fe.severity, fe.category, fe.status,
                  v.vehicle_number
           FROM fleet_exceptions fe
           LEFT JOIN vehicles v ON v.id = fe.vehicle_id
           WHERE (
             fe.description LIKE ? ESCAPE '\\' OR
             fe.rule_code LIKE ? ESCAPE '\\' OR
             fe.category LIKE ? ESCAPE '\\' OR
             v.vehicle_number LIKE ? ESCAPE '\\' OR
             v.registration_number LIKE ? ESCAPE '\\'
           )${vehicleScope.sql}
           ORDER BY fe.created_at DESC
           LIMIT ?`
        )
        .all(term, term, term, term, term, ...vehicleScope.params, GROUP_LIMIT) as any[];
      if (exceptions.length > 0) {
        groups.push({
          type: "exceptions",
          label: "Exceptions",
          results: exceptions.map((row) => ({
            id: row.id,
            title: `${row.vehicle_number ?? "Exception"} · ${row.rule_code}`,
            subtitle: subtitle([row.severity, row.category, row.description]),
            href: `/exceptions?search=${encodeURIComponent(row.rule_code)}`,
          })),
        });
      }

      const cameras = db
        .prepare(
          `SELECT cf.id, cf.name, cf.scope, cf.depot, cf.imei, v.vehicle_number
           FROM camera_feeds cf
           LEFT JOIN vehicles v ON v.id = cf.vehicle_id
           WHERE (
             cf.name LIKE ? ESCAPE '\\' OR
             cf.depot LIKE ? ESCAPE '\\' OR
             cf.imei LIKE ? ESCAPE '\\' OR
             v.vehicle_number LIKE ? ESCAPE '\\'
           )${cameraScope.sql}
           ORDER BY cf.name ASC
           LIMIT ?`
        )
        .all(term, term, term, term, ...cameraScope.params, GROUP_LIMIT) as any[];
      if (cameras.length > 0) {
        groups.push({
          type: "cameras",
          label: "Cameras",
          results: cameras.map((row) => ({
            id: row.id,
            title: row.name,
            subtitle: subtitle([row.scope, row.depot, row.vehicle_number, row.imei]),
            href: `/cameras?search=${encodeURIComponent(query)}`,
          })),
        });
      }
    }

    if (isAdmin) {
      const users = db
        .prepare(
          `SELECT u.id, u.full_name, u.email, u.status, r.name AS role_name
           FROM users u
           LEFT JOIN roles r ON r.id = u.role_id
           WHERE u.full_name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\'
           ORDER BY u.full_name ASC
           LIMIT ?`
        )
        .all(term, term, GROUP_LIMIT) as any[];
      if (users.length > 0) {
        groups.push({
          type: "users",
          label: "Users",
          results: users.map((row) => ({
            id: row.id,
            title: row.full_name,
            subtitle: subtitle([row.email, row.role_name, row.status]),
            href: `/users?search=${encodeURIComponent(query)}`,
          })),
        });
      }
    }

    res.json({ data: { query, groups } });
  } catch (e) {
    next(e);
  }
});

export default router;
