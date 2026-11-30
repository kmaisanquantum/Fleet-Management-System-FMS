import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { canAccessAllClients } from "../utils/roles";

export interface AuthUser {
  id: string;
  email: string;
  roleName: string;
  airportId: string | null;
  /** Clients this user may see (via user_clients); empty for fleet-wide users. */
  clientIds: string[];
  /** Per-request client scope selected in the global header. */
  scopeClientId?: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const TELEMETRY_API_KEY = process.env.TELEMETRY_API_KEY || "dev-telemetry-key-12345";

/** Timing-safe string comparison that tolerates differing lengths. */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign(user, JWT_SECRET, { expiresIn: "15m" });
}

export function signRefreshToken(user: AuthUser): string {
  return jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyRefreshToken(token: string): { id: string } {
  return jwt.verify(token, JWT_SECRET) as { id: string };
}

/** Verify an FMS access (JWT) token, returning its payload. Throws if invalid. */
export function verifyAccessToken(token: string): AuthUser {
  return jwt.verify(token, JWT_SECRET) as AuthUser;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing bearer token" });
  }
  try {
    const user = verifyAccessToken(header.slice("Bearer ".length));
    const selected = req.headers["x-fms-client-id"];
    if (typeof selected === "string" && selected.trim()) {
      const clientId = selected.trim();
      const allowed =
        canAccessAllClients(user.roleName) ||
        (user.clientIds ?? []).length === 0 ||
        (user.clientIds ?? []).includes(clientId);
      req.user = allowed ? { ...user, scopeClientId: clientId } : user;
    } else {
      req.user = user;
    }
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const apiKey = req.headers["x-api-key"] as string | undefined;
  if (!apiKey) {
    return res.status(401).json({ error: "Missing x-api-key header" });
  }

  try {
    if (safeEqual(apiKey, TELEMETRY_API_KEY)) {
      return next();
    }
  } catch {}

  return res.status(401).json({ error: "Invalid x-api-key" });
}

export function apiKeyOrAuth(req: Request, res: Response, next: NextFunction) {
  const apiKey = req.headers["x-api-key"] as string | undefined;
  if (apiKey) {
    try {
      if (safeEqual(apiKey, TELEMETRY_API_KEY)) {
        return next();
      }
    } catch {}
    return res.status(401).json({ error: "Invalid x-api-key" });
  }

  return requireAuth(req, res, next);
}

/**
 * Telemetry ingest bearer-token auth for the MeshSat → FMS webhook path
 * (`POST /api/telemetry/ingest`). Compares the `Authorization: Bearer <token>`
 * value against `TELEMETRY_INGEST_TOKEN` using a timing-safe comparison.
 */
export function requireIngestToken(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.TELEMETRY_INGEST_TOKEN || "";
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing bearer token" });
  }
  const token = header.slice("Bearer ".length);

  try {
    if (expected && safeEqual(token, expected)) {
      return next();
    }
  } catch {}

  return res.status(401).json({ error: "Invalid ingest token" });
}
