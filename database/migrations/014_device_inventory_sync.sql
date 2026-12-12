-- Fleet Management System — Migration 014
-- Device inventory sync: distinguish operator registrations from devices
-- discovered automatically in inbound telemetry.

ALTER TABLE gps_devices
  ADD COLUMN IF NOT EXISTS registration_source TEXT NOT NULL DEFAULT 'manual';

CREATE INDEX IF NOT EXISTS idx_gps_devices_registration_source
  ON gps_devices(registration_source);
