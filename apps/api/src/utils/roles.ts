/**
 * Roles with fleet/national visibility that may see every client's data.
 * Kept separate from `scope.ts` so auth middleware can validate a selected
 * client scope without importing the scope resolver.
 */
export const ALL_CLIENT_ACCESS_ROLES = new Set([
  "admin",
  "fleet_admin",
  "fleet_manager",
  "national_fuel_manager",
  "executive",
  "auditor",
  "finance_officer",
  "procurement_officer",
]);

export function canAccessAllClients(roleName: string): boolean {
  return ALL_CLIENT_ACCESS_ROLES.has(roleName);
}
