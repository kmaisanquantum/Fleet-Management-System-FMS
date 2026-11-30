import { Router } from "express";
import { db } from "../db";
import { requireAuth } from "../middleware/auth";
import { resolveAllowedClientScopes, resolveClientScopes } from "../utils/scope";

const router = Router();
router.use(requireAuth);

const NOTIFICATION_LIMIT = 20;

interface NotificationRow {
  id: string;
  kind: "exception" | "alert";
  severity: string;
  title: string;
  message: string;
  created_at: string;
  vehicle_number: string | null;
  href: string;
}

function scopeClause(expression: string, scopes: string[] | null): { sql: string; params: string[] } {
  if (!scopes || scopes.length === 0) return { sql: "", params: [] };
  return { sql: ` AND ${expression} IN (${scopes.map(() => "?").join(", ")})`, params: scopes };
}

function count(sql: string, params: string[]): number {
  const row = db.prepare(sql).get(...params) as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

/**
 * GET /api/v1/global/summary
 *
 * Small, tenant-scoped counters used by the persistent global status strip.
 * Kept deliberately aggregate-only so it can be polled from every page.
 */
router.get("/summary", (req, res, next) => {
  try {
    const scopes = resolveClientScopes(req.user);
    const vehicleScope = scopeClause("v.client_id", scopes);
    const deviceScope = scopeClause("COALESCE(g.client_id, v.client_id)", scopes);
    const exceptionScope = scopeClause("v.client_id", scopes);
    const alertScope = scopeClause("v.client_id", scopes);
    const commandScope = scopeClause("v.client_id", scopes);

    const vehicles = count(
      `SELECT COUNT(*) AS count FROM vehicles v WHERE 1=1${vehicleScope.sql}`,
      vehicleScope.params
    );

    const deviceRows = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN g.last_seen_at IS NOT NULL AND g.last_seen_at >= datetime('now', '-15 minutes') THEN 1 ELSE 0 END) AS online
         FROM gps_devices g
         LEFT JOIN vehicles v ON v.id = g.vehicle_id
         WHERE g.status = 'active'${deviceScope.sql}`
      )
      .get(...deviceScope.params) as { total?: number; online?: number } | undefined;
    const totalDevices = Number(deviceRows?.total ?? 0);
    const onlineDevices = Number(deviceRows?.online ?? 0);

    const exceptionRows = db
      .prepare(
        `SELECT fe.severity, COUNT(*) AS count
         FROM fleet_exceptions fe
         LEFT JOIN vehicles v ON v.id = fe.vehicle_id
         WHERE fe.status IN ('open', 'investigating')${exceptionScope.sql}
         GROUP BY fe.severity`
      )
      .all(...exceptionScope.params) as { severity: string; count: number }[];
    const exceptionsBySeverity = new Map(exceptionRows.map((row) => [row.severity, Number(row.count)]));

    const unacknowledgedAlerts = count(
      `SELECT COUNT(*) AS count
       FROM fleet_alerts fa
       LEFT JOIN vehicles v ON v.id = fa.vehicle_id
       WHERE fa.acknowledged = 0${alertScope.sql}`,
      alertScope.params
    );

    const pendingCommands = count(
      `SELECT COUNT(*) AS count
       FROM device_commands dc
       LEFT JOIN vehicles v ON v.id = dc.vehicle_id
       WHERE dc.status IN ('queued', 'sent')${commandScope.sql}`,
      commandScope.params
    );

    res.json({
      data: {
        generatedAt: new Date().toISOString(),
        vehicles: {
          total: vehicles,
          devices: totalDevices,
          onlineDevices,
          offlineDevices: Math.max(0, totalDevices - onlineDevices),
        },
        exceptions: {
          critical: exceptionsBySeverity.get("critical") ?? 0,
          warning: exceptionsBySeverity.get("warning") ?? 0,
          info: exceptionsBySeverity.get("info") ?? 0,
          open: [...exceptionsBySeverity.values()].reduce((sum, value) => sum + value, 0),
        },
        alerts: { unacknowledged: unacknowledgedAlerts },
        commands: { pending: pendingCommands },
        scope: { clientId: req.user?.scopeClientId ?? null },
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/global/notifications
 *
 * Recent open exceptions plus unacknowledged tracker alerts. The bell uses a
 * local "last seen" timestamp for its unread badge; no per-user read table is
 * needed for this MVP.
 */
router.get("/notifications", (req, res, next) => {
  try {
    const scopes = resolveClientScopes(req.user);
    const vehicleScope = scopeClause("v.client_id", scopes);
    const isClient = req.user!.roleName === "client_user";
    const isAdmin = req.user!.roleName === "admin";

    const exceptionRows = db
      .prepare(
        `SELECT fe.id, fe.severity, fe.rule_code, fe.description, fe.created_at, v.vehicle_number
         FROM fleet_exceptions fe
         LEFT JOIN vehicles v ON v.id = fe.vehicle_id
         WHERE fe.status IN ('open', 'investigating')${vehicleScope.sql}
         ORDER BY fe.created_at DESC
         LIMIT ?`
      )
      .all(...vehicleScope.params, NOTIFICATION_LIMIT) as {
      id: string;
      severity: string;
      rule_code: string | null;
      description: string | null;
      created_at: string;
      vehicle_number: string | null;
    }[];

    const alertRows = db
      .prepare(
        `SELECT fa.id, fa.severity, fa.alert_type, fa.message, fa.created_at, v.vehicle_number
         FROM fleet_alerts fa
         LEFT JOIN vehicles v ON v.id = fa.vehicle_id
         WHERE fa.acknowledged = 0${vehicleScope.sql}
         ORDER BY fa.created_at DESC
         LIMIT ?`
      )
      .all(...vehicleScope.params, NOTIFICATION_LIMIT) as {
      id: string;
      severity: string;
      alert_type: string;
      message: string;
      created_at: string;
      vehicle_number: string | null;
    }[];

    const items: NotificationRow[] = [
      ...exceptionRows.map((row) => ({
        id: row.id,
        kind: "exception" as const,
        severity: row.severity,
        title: row.vehicle_number ? `${row.vehicle_number} · ${row.rule_code ?? "Exception"}` : row.rule_code ?? "Exception",
        message: row.description ?? "Open exception",
        created_at: row.created_at,
        vehicle_number: row.vehicle_number,
        href: isClient ? "/telemetry" : `/exceptions?search=${encodeURIComponent(row.rule_code ?? "")}`,
      })),
      ...alertRows.map((row) => ({
        id: row.id,
        kind: "alert" as const,
        severity: row.severity,
        title: row.vehicle_number ? `${row.vehicle_number} · ${row.alert_type}` : row.alert_type,
        message: row.message,
        created_at: row.created_at,
        vehicle_number: row.vehicle_number,
        href: isClient ? "/telemetry" : isAdmin ? "/alerts" : "/exceptions",
      })),
    ]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, NOTIFICATION_LIMIT);

    res.json({ data: { generatedAt: new Date().toISOString(), items } });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/global/scope-options
 *
 * Clients the current caller may choose from in the global scope selector.
 */
router.get("/scope-options", (req, res, next) => {
  try {
    const allowedScopes = resolveAllowedClientScopes(req.user);
    const clients = allowedScopes && allowedScopes.length > 0
      ? (db
          .prepare(`SELECT id, name FROM clients WHERE id IN (${allowedScopes.map(() => "?").join(", ")}) ORDER BY name ASC`)
          .all(...allowedScopes) as { id: string; name: string }[])
      : (db.prepare("SELECT id, name FROM clients ORDER BY name ASC").all() as { id: string; name: string }[]);

    res.json({
      data: {
        clients,
        selectedClientId: req.user?.scopeClientId ?? null,
        canSelectAll: clients.length > 1,
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
