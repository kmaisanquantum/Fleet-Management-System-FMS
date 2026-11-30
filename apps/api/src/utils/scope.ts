import { AuthUser } from "../middleware/auth";
import { canAccessAllClients } from "./roles";

export { ALL_CLIENT_ACCESS_ROLES } from "./roles";

/**
 * Resolves the clients (tenants) a user is restricted to, based on the
 * `user_clients` join table (carried on the token). Returns `null` when the
 * user may see all clients: users with no client mapping, or users holding a
 * fleet-wide role. Client users are limited to their own client ids, which are
 * then used to filter `vehicles.client_id`.
 *
 * A per-request `scopeClientId` (from the global client selector) narrows the
 * caller to one client even when their role normally has fleet-wide access.
 */
export function resolveClientScopes(user?: AuthUser | null): string[] | null {
  if (!user) return null;
  if (user.scopeClientId) return [user.scopeClientId];
  return resolveAllowedClientScopes(user);
}

/** All clients a user may choose between, ignoring any active per-request scope. */
export function resolveAllowedClientScopes(user?: AuthUser | null): string[] | null {
  if (!user) return null;
  if (canAccessAllClients(user.roleName)) return null;
  const ids = user.clientIds ?? [];
  if (ids.length === 0) return null;
  return ids;
}
