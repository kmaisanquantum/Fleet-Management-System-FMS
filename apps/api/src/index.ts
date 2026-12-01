import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import path from "path";
import fs from "fs";

import { initSchema } from "./db";
import { ensureBootstrapAccounts } from "./db/bootstrap";
import { errorHandler, notFound } from "./middleware/errorHandler";

import authRoutes from "./routes/auth";
import alertRoutes from "./routes/alerts";
import auditRoutes from "./routes/audit";
import userRoutes from "./routes/users";

import vehiclesRoutes from "./routes/vehicles";
import driversRoutes from "./routes/drivers";
import vehicleAllocationsRoutes from "./routes/vehicleAllocations";
import vehicleFuelLogsRoutes from "./routes/vehicleFuelLogs";
import vehicleTripsRoutes from "./routes/vehicleTrips";
import vehicleInspectionsRoutes from "./routes/vehicleInspections";
import vehicleMaintenanceRoutes from "./routes/vehicleMaintenance";
import fleetDashboardRoutes from "./routes/fleetDashboard";
import fleetAnalyticsRoutes from "./routes/fleetAnalytics";

import gpsRoutes from "./routes/gps";
import deviceInventoryRoutes from "./routes/deviceInventory";
import telemetryRoutes from "./routes/telemetry";
import meshsatRoutes from "./routes/meshsat";
import meshsatMapRoutes from "./routes/meshsatMap";
import deviceCommandsRoutes from "./routes/deviceCommands";
import fuelTransactionsRoutes from "./routes/fuelTransactions";
import fleetOverviewRoutes from "./routes/fleetOverview";
import exceptionsRoutes from "./routes/exceptions";
import driverIntelligenceRoutes from "./routes/driverIntelligence";
import utilisationRoutes from "./routes/utilisation";
import settingsRoutes from "./routes/settings";
import deviceConfigRoutes from "./routes/deviceConfig";
import reportsRoutes from "./routes/reports";
import alertSettingsRoutes from "./routes/alertSettings";
import fuelCardsRoutes from "./routes/fuelCards";
import fuelCardWebhookRoutes from "./routes/fuelCardWebhooks";
import camerasRoutes from "./routes/cameras";
import searchRoutes from "./routes/search";
import globalRoutes from "./routes/global";
import { startAlertMonitor } from "./services/fleetAlerts";
import { startReportScheduler } from "./services/reportScheduler";
import { startCameraMonitor } from "./services/cameras";

initSchema();
ensureBootstrapAccounts();

const app = express();

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") || "*" }));
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 1000, standardHeaders: true, legacyHeaders: false });
app.use("/api", apiLimiter);

// Raw-body webhook ingest must be mounted before express.json() so the HMAC
// signature can be verified against the exact bytes the provider signed.
app.use("/api/v1/fuel-card-webhooks", fuelCardWebhookRoutes);

app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "Fleet Management System API", time: new Date().toISOString() });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/alerts", alertRoutes);
app.use("/api/v1/audit-logs", auditRoutes);
app.use("/api/v1/users", userRoutes);

app.use("/api/v1/vehicles", vehiclesRoutes);
app.use("/api/v1/drivers", driversRoutes);
app.use("/api/v1/vehicle-allocations", vehicleAllocationsRoutes);
app.use("/api/v1/vehicle-fuel-logs", vehicleFuelLogsRoutes);
app.use("/api/v1/vehicle-trips", vehicleTripsRoutes);
app.use("/api/v1/vehicle-inspections", vehicleInspectionsRoutes);
app.use("/api/v1/vehicle-maintenance", vehicleMaintenanceRoutes);
app.use("/api/v1/fleet-dashboard", fleetDashboardRoutes);
app.use("/api/v1/fleet-analytics", fleetAnalyticsRoutes);

app.use("/api/v1/gps", gpsRoutes);
app.use("/api/v1/device-inventory", deviceInventoryRoutes);
// Mounted before the telemetry router so /api/telemetry/commands is handled here
// (the telemetry router applies requireAuth to everything after /ingest).
app.use("/api/telemetry/commands", deviceCommandsRoutes);
app.use("/api/telemetry", telemetryRoutes);
// Hands the SPA a tokenized MeshSat map URL (secret injected server-side).
app.use("/api/meshsat", meshsatRoutes);
// Server-side proxy for the Basic-auth-protected MeshSat map (credential injected
// here so the browser iframe never sees the password wall).
app.use("/api/meshsat-map", meshsatMapRoutes);
app.use("/api/v1/fuel-transactions", fuelTransactionsRoutes);
app.use("/api/v1/fleet", fleetOverviewRoutes);
app.use("/api/v1/fleet", utilisationRoutes);
app.use("/api/v1/exceptions", exceptionsRoutes);
app.use("/api/v1/driver-intelligence", driverIntelligenceRoutes);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/reports", reportsRoutes);
app.use("/api/v1/alert-settings", alertSettingsRoutes);
app.use("/api/v1/fuel-cards", fuelCardsRoutes);
app.use("/api/v1/cameras", camerasRoutes);
app.use("/api/v1/search", searchRoutes);
app.use("/api/v1/global", globalRoutes);
// Remote FMB125 configuration. `/api/devices` is the documented path; the
// `/api/v1/devices` alias lets the SPA reuse its normal token-refresh client.
app.use("/api/devices", deviceConfigRoutes);
app.use("/api/v1/devices", deviceConfigRoutes);

const webDir = process.env.WEB_DIR || path.join(__dirname, "public");
if (fs.existsSync(webDir)) {
  app.use(express.static(webDir));
  app.get(/^\/(?!api|health).*/, (_req, res) => {
    res.sendFile(path.join(webDir, "index.html"));
  });
}

app.use(notFound);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 4000;
app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Fleet Management System API listening on port ${PORT}`);
  startAlertMonitor();
  startReportScheduler();
  startCameraMonitor();
});

export default app;
