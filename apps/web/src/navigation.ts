export interface NavItem {
  to: string;
  label: string;
  adminOnly?: boolean;
  keywords?: string[];
}

export interface NavGroup {
  title: string;
  adminOnly?: boolean;
  clientPortal?: boolean;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Client Telemetry",
    clientPortal: true,
    items: [
      { to: "/telemetry", label: "Vehicle Live Status", keywords: ["tracker", "imei", "gps", "device"] },
      { to: "/telemetry-report", label: "Fuel & Alerts Report", keywords: ["telemetry", "report"] },
    ],
  },
  {
    title: "Fleet Intelligence",
    items: [
      { to: "/fleet", label: "Fleet Overview", keywords: ["dashboard", "summary"] },
      { to: "/live-map", label: "Live Fleet Map", keywords: ["map", "location", "gps"] },
      { to: "/exceptions", label: "Exception Centre", keywords: ["alerts", "fraud", "variance"] },
      { to: "/fuel-intelligence", label: "Fuel Intelligence", keywords: ["fuel", "consumption"] },
      { to: "/driver-intelligence", label: "Driver Intelligence", keywords: ["driver", "safety", "score"] },
      { to: "/utilisation", label: "Utilisation Analytics", keywords: ["usage", "analytics"] },
    ],
  },
  {
    title: "Reporting & Alerts",
    items: [
      { to: "/reports", label: "Fleet Reports", keywords: ["report", "export"] },
      { to: "/alerts-settings", label: "Alerts & Email Rules", adminOnly: true, keywords: ["alerts", "email", "rules"] },
    ],
  },
  {
    title: "Operations & Register",
    items: [
      { to: "/vehicles", label: "Vehicles Register", keywords: ["vehicle", "fleet", "registration"] },
      { to: "/drivers", label: "Driver Register", keywords: ["driver", "employee", "licence"] },
      { to: "/fleet-allocations", label: "Allocations", keywords: ["assignment", "custodian"] },
      { to: "/fleet-fuel", label: "Vehicle Fuel Logs", keywords: ["fuel", "logs", "refuel"] },
      { to: "/fuel-cards", label: "Fuel Cards", keywords: ["card", "fuel", "provider"] },
      { to: "/fleet-trips", label: "Trips & Mileage", keywords: ["trip", "mileage", "odometer"] },
      { to: "/fleet-inspections", label: "Daily Inspections", keywords: ["inspection", "checklist"] },
      { to: "/fleet-maintenance", label: "Maintenance & Repairs", keywords: ["service", "repair", "work order"] },
      { to: "/fleet-consumption", label: "Division Analytics", keywords: ["consumption", "division"] },
    ],
  },
  {
    title: "Device Management",
    items: [
      { to: "/device-inventory", label: "Device Inventory", keywords: ["device", "tracker", "vendor", "brand", "model", "imei"] },
      { to: "/device-configurator", label: "FMB125 Configurator", keywords: ["tracker", "imei", "config", "fmb125"] },
      { to: "/cameras", label: "Cameras", keywords: ["camera", "feed", "snapshot"] },
    ],
  },
  {
    title: "Administration",
    adminOnly: true,
    items: [
      { to: "/alerts", label: "Alerts", keywords: ["alert", "notification"] },
      { to: "/audit", label: "Audit Logs", keywords: ["audit", "history", "activity"] },
      { to: "/users", label: "Users & Roles", adminOnly: true, keywords: ["user", "role", "access"] },
      { to: "/settings", label: "System Settings", keywords: ["settings", "configuration", "rules"] },
    ],
  },
];

/** Filters navigation groups/items to what the given role may access. */
export function visibleNavGroups(role?: string | null): NavGroup[] {
  const isClientPortal = role === "client_user";
  return NAV_GROUPS.map((group) => {
    if (isClientPortal && !group.clientPortal) return null;
    if (group.adminOnly && role !== "admin") return null;
    const items = group.items.filter((item) => !(item.adminOnly && role !== "admin"));
    if (items.length === 0) return null;
    return { ...group, items };
  }).filter(Boolean) as NavGroup[];
}
